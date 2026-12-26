// Optional direct MP4 writer. The caller supplies a new temporary file and
// keeps ownership of the RGBA buffer. Only FFmpeg-owned YUV enters the codec.
#define NAPI_VERSION 8
#include <node_api.h>
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <condition_variable>
#include <cstring>
#include <exception>
#include <memory>
#include <mutex>
#include <stdexcept>
#include <string>
#include <thread>
extern "C" {
#include <libavformat/avformat.h>
#include <libavcodec/avcodec.h>
#include <libavutil/opt.h>
#include <libswscale/swscale.h>
}

namespace {
void check(int result, const char* stage) {
    if (result >= 0) return;
    char error[AV_ERROR_MAX_STRING_SIZE] = {};
    av_strerror(result, error, sizeof error);
    throw std::runtime_error(std::string(stage) + ": " + error);
}

class Encoder {
    AVFormatContext* file = nullptr;
    AVCodecContext* codec = nullptr;
    AVStream* stream = nullptr;
    // The producer copies into FFmpeg-owned padded rows and immediately
    // returns the JS buffer. At most one more frame can wait behind the
    // current conversion, even when the encoder is slower than the renderer.
    struct Slot { AVFrame* rgba = nullptr; int repeat = 0; };
    Slot slots[2];
    unsigned next = 0, pending = 0;
    std::thread thread;
    std::condition_variable changed;
    std::mutex mutex;
    std::exception_ptr failure;
    bool stopping = false;
    AVFrame* yuv = nullptr;
    AVPacket* packet = nullptr;
    SwsContext* scale = nullptr;
    int64_t position = 0;

    void send(AVFrame* frame) {
        check(avcodec_send_frame(codec, frame), "send frame");
        for (;;) {
            const int status = avcodec_receive_packet(codec, packet);
            if (status == AVERROR_EOF || status == AVERROR(EAGAIN)) return;
            check(status, "encode video");
            packet->stream_index = stream->index;
            if (!packet->duration) packet->duration = 1;
            av_packet_rescale_ts(packet, codec->time_base, stream->time_base);
            check(av_interleaved_write_frame(file, packet), "write packet");
        }
    }

    void consume() {
        try {
            std::unique_lock<std::mutex> lock(mutex);
            for (;;) {
                changed.wait(lock, [this]{ return stopping || pending; });
                if (!pending) return;
                const auto slot = slots[next];
                lock.unlock();
                check(av_frame_make_writable(yuv), "reuse frame");
                check(sws_scale_frame(scale, yuv, slot.rgba), "convert pixels");
                for (int i = 0; i < slot.repeat; ++i) {
                    yuv->pts = position++;
                    send(yuv);
                }
                lock.lock();
                next ^= 1;
                --pending;
                changed.notify_one();
            }
        } catch (...) {
            std::lock_guard<std::mutex> lock(mutex);
            failure = std::current_exception();
            changed.notify_one();
        }
    }

    void stop() {
        if (!thread.joinable()) return;
        {
            std::lock_guard<std::mutex> lock(mutex);
            stopping = true;
        }
        changed.notify_one();
        thread.join();
    }

public:
    Encoder() = default;
    Encoder(const Encoder&) = delete;
    Encoder& operator=(const Encoder&) = delete;
    ~Encoder() {
        stop();
        if (file && file->pb) avio_closep(&file->pb);
        if (file) avformat_free_context(file);
        avcodec_free_context(&codec);
        for (auto& slot : slots) av_frame_free(&slot.rgba);
        av_frame_free(&yuv);
        av_packet_free(&packet);
        sws_freeContext(scale);
    }

    void open(const std::string& path, int w, int h, double fps, const std::string& profile,
              const std::string& name, const std::string& preset, double quality) {
        if ((w & 1) || (h & 1) || fps < 0.001 || fps > 240 || quality < 0 || quality > 51)
            throw std::invalid_argument("Invalid MP4 dimensions, frame rate or quality");
        bool gpu = name == "h264_nvenc";
        if (!gpu && name != "libx264") throw std::invalid_argument("Unsupported encoder");
        if (profile != "standard" && profile != "high" && (profile != "studio" || gpu))
            throw std::invalid_argument("Unsupported MP4 profile");
        const AVCodec* encoder = avcodec_find_encoder_by_name(name.c_str());
        if (!encoder) throw std::runtime_error("Missing encoder in FFmpeg SDK: " + name);
        // Explicit file protocol also governs the faststart second pass.
        const std::string url = "file:" + path;
        check(avformat_alloc_output_context2(&file, nullptr, "mp4", url.c_str()), "create MP4");
        stream = avformat_new_stream(file, nullptr);
        codec = avcodec_alloc_context3(encoder);
        packet = av_packet_alloc();
        yuv = av_frame_alloc();
        if (!stream || !codec || !packet || !yuv) throw std::bad_alloc();
        for (auto& slot : slots) {
            auto* rgba = slot.rgba = av_frame_alloc();
            if (!rgba) throw std::bad_alloc();
            rgba->format = AV_PIX_FMT_RGBA;
            rgba->width = w;
            rgba->height = h;
            check(av_frame_get_buffer(rgba, 64), "allocate RGBA staging frame");
        }

        codec->width = yuv->width = w;
        codec->height = yuv->height = h;
        codec->framerate = av_d2q(fps, 1000000);
        codec->time_base = av_inv_q(codec->framerate);
        codec->sample_aspect_ratio = {1, 1};
        codec->pix_fmt = profile == "studio" ? AV_PIX_FMT_YUV444P : AV_PIX_FMT_YUV420P;
        yuv->format = codec->pix_fmt;
        yuv->duration = 1;
        codec->flags |= AV_CODEC_FLAG_GLOBAL_HEADER;
        codec->log_level_offset = AV_LOG_INFO - AV_LOG_ERROR;
        check(av_opt_set(codec->priv_data, "preset", preset.c_str(), 0), "encoder preset");
        check(av_opt_set_double(codec->priv_data, gpu ? "cq" : "crf", quality, 0), "encoder quality");
        if (gpu) codec->bit_rate = 0;
        const bool graded = profile != "standard";
        if (graded) {
            codec->color_range = yuv->color_range = AVCOL_RANGE_MPEG;
            codec->color_primaries = yuv->color_primaries = AVCOL_PRI_BT709;
            codec->colorspace = yuv->colorspace = AVCOL_SPC_BT709;
            codec->color_trc = yuv->color_trc = AVCOL_TRC_BT709;
        }
        check(avcodec_open2(codec, encoder, nullptr), "open encoder");
        stream->time_base = codec->time_base;
        stream->avg_frame_rate = codec->framerate;
        check(avcodec_parameters_from_context(stream->codecpar, codec), "set video parameters");
        check(av_frame_get_buffer(yuv, 32), "allocate YUV frame");
        const int flags = graded ? SWS_LANCZOS | SWS_ACCURATE_RND | SWS_FULL_CHR_H_INT : SWS_BICUBIC;
        scale = sws_alloc_context();
        if (!scale) throw std::bad_alloc();
        scale->threads = w * h < 640 * 480 ? 1 : w * h <= 1920 * 1080 ? 4 : 8;
        scale->src_w = scale->dst_w = w;
        scale->src_h = scale->dst_h = h;
        scale->src_format = AV_PIX_FMT_RGBA;
        scale->dst_format = codec->pix_fmt;
        scale->flags = flags;
        check(sws_init_context(scale, nullptr, nullptr), "initialize color conversion");
        if (graded) {
            const int* matrix = sws_getCoefficients(SWS_CS_ITU709);
            check(sws_setColorspaceDetails(scale, matrix, 1, matrix, 0, 0, 1 << 16, 1 << 16), "set Rec.709 matrix");
        }

        check(avio_open(&file->pb, url.c_str(), AVIO_FLAG_WRITE), "open temporary file");
        check(av_opt_set(file->priv_data, "movflags", "+faststart", 0), "set faststart");
        check(avformat_write_header(file, nullptr), "write header");
        thread = std::thread([this]{ consume(); });
    }

    void write(const uint8_t* ptr, size_t length, int repeat) {
        const size_t stride = size_t(slots[0].rgba->width) * 4;
        if (!ptr || length != stride * slots[0].rgba->height)
            throw std::invalid_argument("Expected one complete RGBA frame");
        std::unique_lock<std::mutex> lock(mutex);
        changed.wait(lock, [this]{ return failure || pending < 2; });
        if (failure) std::rethrow_exception(failure);
        auto& slot = slots[(next + pending) % 2];
        const auto dst = slot.rgba;
        slot.repeat = repeat;
        // A sole JS producer owns this free slot. The consumer may advance
        // next while we copy, but next + pending is unchanged modulo two.
        lock.unlock();
        if (stride == size_t(dst->linesize[0])) std::memcpy(dst->data[0], ptr, length);
        else for (int y = 0; y < dst->height; ++y)
            std::memcpy(dst->data[0] + size_t(y) * dst->linesize[0], ptr + y * stride, stride);
        lock.lock();
        if (failure) std::rethrow_exception(failure);
        ++pending;
        changed.notify_one();
    }

    void finish() {
        stop();
        if (failure) std::rethrow_exception(failure);
        if (!position) throw std::invalid_argument("Empty export");
        send(nullptr);
        check(av_write_trailer(file), "finish MP4");
        check(avio_closep(&file->pb), "close MP4");
    }
};

using Handle = std::unique_ptr<Encoder>;
constexpr napi_type_tag tag{0x98895be6dcd24f51ULL, 0x8f4219c8ebc5de13ULL};

Handle& get(napi_env env, napi_value value) {
    bool ok = false;
    void* data = nullptr;
    if (napi_check_object_type_tag(env, value, &tag, &ok) != napi_ok || !ok ||
        napi_get_value_external(env, value, &data) != napi_ok || !data)
        throw std::invalid_argument("Invalid encoder handle");
    return *static_cast<Handle*>(data);
}

std::string text(napi_env env, napi_value v) {
    size_t len = 0;
    if (napi_get_value_string_utf8(env, v, nullptr, 0, &len) != napi_ok || !len || len > 65535)
        throw std::invalid_argument("Expected a nonempty encoder string");
    std::string s(len, '\0');
    if (napi_get_value_string_utf8(env, v, s.data(), len + 1, nullptr) != napi_ok ||
        s.find('\0') != std::string::npos) throw std::invalid_argument("Invalid string");
    return s;
}

double number(napi_env env, napi_value value) {
    double result;
    if (napi_get_value_double(env, value, &result) != napi_ok || !std::isfinite(result))
        throw std::invalid_argument("Expected a finite number");
    return result;
}

int integer(napi_env env, napi_value value, int maximum) {
    double result = number(env, value);
    if (result < 1 || result > maximum || std::floor(result) != result)
        throw std::invalid_argument("Invalid encoder dimension or repeat count");
    return static_cast<int>(result);
}

template<int Op, size_t Args>
napi_value invoke(napi_env env, napi_callback_info info) {
    try {
        napi_value argv[Args], result;
        size_t argc = Args;
        if (napi_get_cb_info(env, info, &argc, argv, nullptr, nullptr) != napi_ok || argc != Args)
            throw std::invalid_argument("Invalid argument count");
        napi_get_undefined(env, &result);
        if constexpr (Op == 0) {
            auto handle = std::make_unique<Handle>(std::make_unique<Encoder>());
            (*handle)->open(text(env, argv[0]), integer(env, argv[1], 16384), integer(env, argv[2], 16384),
                            number(env, argv[3]), text(env, argv[4]), text(env, argv[5]), text(env, argv[6]),
                            number(env, argv[7]));
            if (napi_create_external(env, handle.get(), [](napi_env, void* ptr, void*) {
                delete static_cast<Handle*>(ptr);
            }, nullptr, &result) != napi_ok) throw std::runtime_error("Cannot wrap encoder");
            handle.release();
            if (napi_type_tag_object(env, result, &tag) != napi_ok) throw std::runtime_error("Cannot tag encoder");
        } else {
            Handle& h = get(env, argv[0]);
            if constexpr (Op == 1) {
                if (!h) throw std::runtime_error("Encoder is closed");
                void* data = nullptr;
                napi_typedarray_type type;
                size_t length = 0;
                if (napi_get_typedarray_info(env, argv[1], &type, &length, &data, nullptr, nullptr) != napi_ok ||
                    type != napi_uint8_array) throw std::invalid_argument("Expected RGBA bytes");
                h->write(static_cast<uint8_t*>(data), length, integer(env, argv[2], 1024));
            } else {
                Handle take = std::move(h);
                if constexpr (Op == 2) {
                    if (!take) throw std::runtime_error("Encoder is closed");
                    take->finish();
                }
            }
        }
        return result;
    } catch (const std::exception& e) {
        napi_throw_error(env, nullptr, e.what());
        return nullptr;
    }
}
} // namespace

NAPI_MODULE_INIT() {
    napi_property_descriptor methods[] = {
        {"open", nullptr, invoke<0, 8>, nullptr, nullptr, nullptr, napi_default, nullptr},
        {"write", nullptr, invoke<1, 3>, nullptr, nullptr, nullptr, napi_default, nullptr},
        {"finish", nullptr, invoke<2, 1>, nullptr, nullptr, nullptr, napi_default, nullptr},
        {"abort", nullptr, invoke<3, 1>, nullptr, nullptr, nullptr, napi_default, nullptr},
    };
    if (napi_define_properties(env, exports, 4, methods) != napi_ok) return nullptr;
    return exports;
}
