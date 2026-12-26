#define NAPI_VERSION 8
#include <node_api.h>
#include <charconv>
#include <cstring>
#include <memory>
#include <string>
#include <string_view>
extern "C" {
#include <libavcodec/avcodec.h>
#include <libavformat/avformat.h>
#include <libavfilter/buffersrc.h>
#include <libavfilter/buffersink.h>
#include <libavutil/parseutils.h>
}

namespace {
constexpr int64_t maxPixels = 4096 * 4096;

bool validSize(int width, int height) {
    return width > 0 && height > 0 && width <= 8192 && height <= 8192 &&
           int64_t(width) * height <= maxPixels;
}

// The caller resolves local filenames. Never interpret an argument as a
// protocol, a remote share or a device path in the in-process decoder.
bool localPath(std::string_view path) {
#ifdef _WIN32
    return path.size() > 3 && ((path[0] >= 'A' && path[0] <= 'Z') || (path[0] >= 'a' && path[0] <= 'z')) &&
           path[1] == ':' && (path[2] == '/' || path[2] == '\\') && path.find(':', 2) == path.npos;
#else
    return path.starts_with("/") && !path.starts_with("//");
#endif
}

// Only accept the fixed pipeline emitted by videoFilter() and resize().
// In particular no graph labels, source filters, arbitrary expressions or
// filesystem options can reach the libavfilter parser via the binding.
bool take(std::string_view &s, std::string_view prefix) {
    if (!s.starts_with(prefix)) return false;
    s.remove_prefix(prefix.size());
    return true;
}

bool integer(std::string_view &s, unsigned &value) {
    const auto result = std::from_chars(s.data(), s.data() + s.size(), value);
    if (result.ec != std::errc{} || value > INT32_MAX) return false;
    s.remove_prefix(result.ptr - s.data());
    return true;
}

bool scaleAxis(std::string_view &s, bool horizontal) {
    if (!take(s, horizontal ? "'min(iw," : "'min(ih,")) return false;
    unsigned n;
    if (take(s, horizontal ? "ceil(iw*" : "ceil(ih*")) {
        if (!(take(s, "min(") || take(s, "max(")) ||
            !integer(s, n) || !n || !take(s, "/iw,") ||
            !integer(s, n) || !n || !take(s, "/ih))")) return false;
    } else if (!integer(s, n) || !n) return false;
    return take(s, ")'");
}

bool videoFilters(std::string_view s) {
    if (!take(s, "tpad=stop_mode=clone:stop=-1,fps=")) return false;
    double fps;
    const auto rate = std::from_chars(s.data(), s.data() + s.size(), fps, std::chars_format::fixed);
    if (rate.ec != std::errc{} || !(fps >= 0.001 && fps <= 240)) return false;
    s.remove_prefix(rate.ptr - s.data());
    if (!take(s, ":start_time=0:round=up")) return false;
    if (take(s, ",trim=end_frame=")) {
        unsigned end, offset, next = 0, count = 0;
        if (!integer(s, end) || !take(s, ",select='")) return false;
        do {
            if (++count > 64 || !take(s, "eq(n,") || !integer(s, offset) ||
                offset < next || offset >= end || !take(s, ")")) return false;
            next = offset + 1;
        } while (take(s, "+"));
        if (next != end || !take(s, "'")) return false;
    }
    return s.empty() || (take(s, ",scale=") && scaleAxis(s, true) && take(s, ":") &&
                         scaleAxis(s, false) && s == ":flags=lanczos");
}

// One reader per clip clock. Demux, decode and filter on a libuv worker.
// Only copy to JS-owned memory on the JS thread, where it cannot be detached
// during the copy. A read owns the reader until its completion callback.
struct Decoder {
    std::string path, seek, filters;
    AVFormatContext *file = nullptr;
    AVStream *stream = nullptr;
    AVCodecContext *codec = nullptr;
    AVFilterGraph *graph = nullptr;
    AVFilterContext *source = nullptr, *sink = nullptr;
    AVPacket *packet = nullptr;
    AVFrame *frame = nullptr;
    int64_t origin = 0;
    bool draining = false, ready = false;

    ~Decoder() {
        av_frame_free(&frame);
        av_packet_free(&packet);
        avfilter_graph_free(&graph);
        avcodec_free_context(&codec);
        avformat_close_input(&file);
    }

    bool open() {
        int64_t us;
        const auto *mov = av_find_input_format("mov");
        if (!mov || av_parse_time(&us, seek.c_str(), 1) < 0 || us < 0) return false;
        file = avformat_alloc_context();
        if (!file || !(file->protocol_whitelist = av_strdup("file")) ||
            !(file->codec_whitelist = av_strdup("h264"))) return false;
        file->max_streams = 64;
        if (avformat_open_input(&file, path.c_str(), mov, nullptr) < 0) return false;
        // The MOV header has all the metadata needed to select 0:v:0.
        // Skip avformat_find_stream_info: it can open arbitrary other codecs
        // and decode frames before we can apply max_pixels.
        for (unsigned i = 0; i < file->nb_streams; ++i) {
            auto *candidate = file->streams[i];
            if (candidate->start_time != AV_NOPTS_VALUE && candidate->start_time < 0) return false;
            if (!stream && candidate->codecpar->codec_type == AVMEDIA_TYPE_VIDEO) stream = candidate;
            else candidate->discard = AVDISCARD_ALL;
        }
        if (!stream || stream->start_time != 0 || stream->duration <= 0 ||
            (stream->disposition & AV_DISPOSITION_ATTACHED_PIC) ||
            stream->time_base.num <= 0 || stream->time_base.den <= 0 ||
            stream->avg_frame_rate.num <= 0 || stream->avg_frame_rate.den <= 0 ||
            stream->r_frame_rate.num <= 0 || stream->r_frame_rate.den <= 0 ||
            av_cmp_q(stream->avg_frame_rate, AVRational{240, 1}) > 0 ||
            av_cmp_q(stream->avg_frame_rate, stream->r_frame_rate) != 0) return false;
        const auto *par = stream->codecpar;
        if (par->codec_id != AV_CODEC_ID_H264 || !validSize(par->width, par->height) ||
            (par->format != AV_PIX_FMT_NONE && par->format != AV_PIX_FMT_YUV420P) ||
            av_packet_side_data_get(par->coded_side_data, par->nb_coded_side_data,
                                    AV_PKT_DATA_DISPLAYMATRIX)) return false;
        const auto *decoder = avcodec_find_decoder(par->codec_id);
        if (!decoder || !(codec = avcodec_alloc_context3(decoder)) ||
            avcodec_parameters_to_context(codec, par) < 0) return false;
        codec->max_pixels = maxPixels;
        codec->thread_count = 2;
        codec->pkt_timebase = stream->time_base;
        if (avcodec_open2(codec, decoder, nullptr) < 0) return false;
        // -ss -noaccurate_seek keeps keyframe preroll. Subtract the trim in
        // input ticks before the common fps filter decides what to keep.
        const AVRational microseconds{1, AV_TIME_BASE};
        const auto end = av_rescale_q(stream->duration, stream->time_base, microseconds);
        if (end <= 0) return false;
        if (us > end) us = end;
        origin = av_rescale_q(us, microseconds, stream->time_base);
        if (origin < 0 || (us && avformat_seek_file(file, stream->index, INT64_MIN, origin, origin, 0) < 0))
            return false;
        packet = av_packet_alloc();
        frame = av_frame_alloc();
        return packet && frame;
    }

    bool configure() {
        graph = avfilter_graph_alloc();
        if (!graph) return false;
        graph->nb_threads = 2;
        const auto *input = avfilter_get_by_name("buffer");
        const auto *output = avfilter_get_by_name("buffersink");
        if (!input || !output || !(source = avfilter_graph_alloc_filter(graph, input, "in")) ||
            avfilter_graph_create_filter(&sink, output, "out", nullptr, nullptr, graph) < 0) return false;
        auto *params = av_buffersrc_parameters_alloc();
        if (!params) return false;
        params->format = frame->format;
        params->width = frame->width;
        params->height = frame->height;
        params->time_base = stream->time_base;
        params->frame_rate = stream->avg_frame_rate;
        params->sample_aspect_ratio = frame->sample_aspect_ratio;
        params->color_space = frame->colorspace;
        params->color_range = frame->color_range;
        const int status = av_buffersrc_parameters_set(source, params);
        av_free(params);
        if (status < 0 || avfilter_init_str(source, nullptr) < 0) return false;
        AVFilterInOut *ins = nullptr, *outs = nullptr;
        const bool linked = avfilter_graph_parse2(graph, filters.c_str(), &ins, &outs) >= 0 &&
            ins && !ins->next && outs && !outs->next &&
            avfilter_link(source, 0, ins->filter_ctx, ins->pad_idx) >= 0 &&
            avfilter_link(outs->filter_ctx, outs->pad_idx, sink, 0) >= 0;
        avfilter_inout_free(&ins);
        avfilter_inout_free(&outs);
        return linked && avfilter_graph_config(graph, nullptr) >= 0;
    }

    bool feed() {
        for (;;) {
            const int status = avcodec_receive_frame(codec, frame);
            if (status == AVERROR_EOF) return source && av_buffersrc_add_frame(source, nullptr) >= 0;
            if (status >= 0) {
                if (frame->format != AV_PIX_FMT_YUV420P || !validSize(frame->width, frame->height) ||
                    frame->best_effort_timestamp < 0 || frame->best_effort_timestamp > stream->duration ||
                    (frame->flags & AV_FRAME_FLAG_CORRUPT) || frame->decode_error_flags ||
                    frame->width != stream->codecpar->width || frame->height != stream->codecpar->height ||
                    av_frame_get_side_data(frame, AV_FRAME_DATA_DISPLAYMATRIX) ||
                    (!source && !configure())) return false;
                frame->pts = frame->best_effort_timestamp - origin;
                return av_buffersrc_add_frame(source, frame) >= 0;
            }
            if (status != AVERROR(EAGAIN) || draining) return false;
            int result;
            while ((result = av_read_frame(file, packet)) >= 0 && packet->stream_index != stream->index)
                av_packet_unref(packet);
            if (result < 0 && result != AVERROR_EOF) return false;
            draining = result == AVERROR_EOF;
            result = avcodec_send_packet(codec, draining ? nullptr : packet);
            av_packet_unref(packet);
            if (result < 0) return false;
        }
    }

    bool next() {
        if (!file && !open()) return false;
        av_frame_unref(frame);
        if (!source && !feed()) return false;
        int result;
        while ((result = av_buffersink_get_frame(sink, frame)) == AVERROR(EAGAIN))
            if (!feed()) return false;
        return result >= 0 && frame->format == AV_PIX_FMT_RGBA && frame->data[0] &&
               validSize(frame->width, frame->height) && frame->linesize[0] / 4 >= frame->width;
    }
};

struct Reader {
    std::unique_ptr<Decoder> decoder = std::make_unique<Decoder>();
    napi_async_work work = nullptr;
    napi_ref owner = nullptr;
    napi_deferred deferred = nullptr;
};

static constexpr napi_type_tag tag{0x9ff769be5ef7f124ULL, 0x50b06441f31a451bULL};

static Reader *get(napi_env env, napi_value self) {
    bool tagged = false;
    void *data;
    if (napi_check_object_type_tag(env, self, &tag, &tagged) != napi_ok || !tagged ||
        napi_unwrap(env, self, &data) != napi_ok || static_cast<Reader *>(data)->work) {
        napi_throw_error(env, nullptr, "Invalid or busy video reader");
        return nullptr;
    }
    return static_cast<Reader *>(data);
}

static void execute(napi_env, void *data) {
    auto &decoder = *static_cast<Reader *>(data)->decoder;
    decoder.ready = decoder.next();
}

static void cleanup(napi_env env, Reader *reader) {
    if (reader->work) napi_delete_async_work(env, reader->work);
    reader->work = nullptr;
    if (reader->owner) napi_delete_reference(env, reader->owner);
    reader->owner = nullptr;
}

static void complete(napi_env env, napi_status status, void *data) {
    auto *reader = static_cast<Reader *>(data);
    napi_value result;
    if (status == napi_ok && reader->decoder->ready) {
        const auto *frame = reader->decoder->frame;
        napi_value width, height;
        napi_create_array_with_length(env, 2, &result);
        napi_create_int32(env, frame->width, &width);
        napi_create_int32(env, frame->height, &height);
        napi_set_element(env, result, 0, width);
        napi_set_element(env, result, 1, height);
    } else {
        reader->decoder.reset();
        napi_get_undefined(env, &result);
    }
    napi_resolve_deferred(env, reader->deferred, result);
    cleanup(env, reader);
}

static napi_value readFrame(napi_env env, napi_callback_info info) {
    napi_value self, promise, name;
    napi_get_cb_info(env, info, nullptr, nullptr, &self, nullptr);
    auto *reader = get(env, self);
    if (!reader) return nullptr;
    if (!reader->decoder ||
        napi_create_string_utf8(env, "vanta.decode", NAPI_AUTO_LENGTH, &name) != napi_ok ||
        napi_create_reference(env, self, 1, &reader->owner) != napi_ok ||
        napi_create_async_work(env, nullptr, name, execute, complete, reader, &reader->work) != napi_ok ||
        napi_create_promise(env, &reader->deferred, &promise) != napi_ok ||
        napi_queue_async_work(env, reader->work) != napi_ok) {
        cleanup(env, reader);
        napi_throw_error(env, nullptr, "Cannot read from video reader");
        return nullptr;
    }
    return promise;
}

static napi_value copy(napi_env env, napi_callback_info info) {
    napi_value self, bytes;
    size_t argc = 1, length;
    napi_get_cb_info(env, info, &argc, &bytes, &self, nullptr);
    auto *reader = get(env, self);
    if (!reader) return nullptr;
    const auto *frame = reader->decoder && reader->decoder->ready ? reader->decoder->frame : nullptr;
    napi_typedarray_type type;
    void *data;
    if (!frame || argc != 1 ||
        napi_get_typedarray_info(env, bytes, &type, &length, &data, nullptr, nullptr) != napi_ok ||
        type != napi_uint8_clamped_array || !data || length != size_t(frame->width) * frame->height * 4) {
        napi_throw_type_error(env, nullptr, "Expected an RGBA ImageData buffer for the current frame");
        return nullptr;
    }
    const size_t stride = size_t(frame->width) * 4;
    for (int row = 0; row < frame->height; ++row)
        std::memcpy(static_cast<uint8_t *>(data) + row * stride,
                    frame->data[0] + size_t(row) * frame->linesize[0], stride);
    return self;
}

static napi_value closeReader(napi_env env, napi_callback_info info) {
    napi_value self;
    napi_get_cb_info(env, info, nullptr, nullptr, &self, nullptr);
    auto *reader = get(env, self);
    if (!reader) return nullptr;
    reader->decoder.reset();
    return self;
}

static bool stringArg(napi_env env, napi_value arg, std::string &out) {
    size_t length;
    if (napi_get_value_string_utf8(env, arg, nullptr, 0, &length) != napi_ok ||
        !length || length > 131072) return false;
    out.resize(length);
    return napi_get_value_string_utf8(env, arg, out.data(), length + 1, nullptr) == napi_ok &&
           out.find('\0') == std::string::npos;
}

static napi_value create(napi_env env, napi_callback_info info) {
    size_t argc = 3;
    napi_value args[3], self;
    auto reader = std::make_unique<Reader>();
    auto &decoder = *reader->decoder;
    if (napi_get_cb_info(env, info, &argc, args, nullptr, nullptr) != napi_ok || argc != 3 ||
        !stringArg(env, args[0], decoder.path) || !localPath(decoder.path) ||
        !stringArg(env, args[1], decoder.seek) || decoder.seek.size() > 32 ||
        !stringArg(env, args[2], decoder.filters) || !videoFilters(decoder.filters)) {
        napi_throw_type_error(env, nullptr, "Expected an absolute local path, timestamp and Vanta video filters");
        return nullptr;
    }
    decoder.path.insert(0, "file:");
    decoder.filters += ",format=rgba";
    const napi_property_descriptor methods[] = {
        {"read", nullptr, readFrame, nullptr, nullptr, nullptr, napi_default, nullptr},
        {"copy", nullptr, copy, nullptr, nullptr, nullptr, napi_default, nullptr},
        {"close", nullptr, closeReader, nullptr, nullptr, nullptr, napi_default, nullptr}
    };
    auto destroy = [](napi_env, void *data, void *) { delete static_cast<Reader *>(data); };
    if (napi_create_object(env, &self) != napi_ok || napi_type_tag_object(env, self, &tag) != napi_ok ||
        napi_define_properties(env, self, 3, methods) != napi_ok ||
        napi_wrap(env, self, reader.get(), destroy, nullptr, nullptr) != napi_ok) {
        napi_throw_error(env, nullptr, "Cannot create video reader");
        return nullptr;
    }
    reader.release();
    return self;
}
} // namespace

NAPI_MODULE_INIT() {
    napi_value fn;
    if (napi_create_function(env, "create", NAPI_AUTO_LENGTH, create, nullptr, &fn) != napi_ok ||
        napi_set_named_property(env, exports, "create", fn) != napi_ok) return nullptr;
    return exports;
}
