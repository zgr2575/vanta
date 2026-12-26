#define NAPI_VERSION 8
#include <node_api.h>
#include <cmath>
#include <cstdint>

extern "C" bool vanta_sample(const double*, size_t, double*, size_t, double, size_t, double);

struct View {
    double *data;
    size_t count;

    bool read(napi_env env, napi_value arg) {
        napi_typedarray_type type;
        napi_value buffer;
        bool plain;
        void *ptr;
        if (napi_get_typedarray_info(env, arg, &type, &count, &ptr, &buffer, nullptr) != napi_ok ||
            type != napi_float64_array || !count || count > PTRDIFF_MAX / sizeof(double) ||
            !ptr || reinterpret_cast<uintptr_t>(ptr) % alignof(double) ||
            napi_is_arraybuffer(env, buffer, &plain) != napi_ok || !plain) return false;
        data = static_cast<double *>(ptr);
        return true;
    }
    bool overlaps(const View &other) const {
        const auto a = reinterpret_cast<uintptr_t>(data), b = reinterpret_cast<uintptr_t>(other.data);
        return a <= b ? b - a < count * sizeof(double) : a - b < other.count * sizeof(double);
    }
};

static napi_value sample(napi_env env, napi_callback_info info) {
    size_t argc = 5;
    napi_value args[5];
    View input, output;
    double frame, frames, step = 1;
    if (napi_get_cb_info(env, info, &argc, args, nullptr, nullptr) != napi_ok || argc < 4 ||
        !input.read(env, args[0]) || !output.read(env, args[1]) || input.overlaps(output) ||
        napi_get_value_double(env, args[2], &frame) != napi_ok ||
        napi_get_value_double(env, args[3], &frames) != napi_ok ||
        (argc == 5 && napi_get_value_double(env, args[4], &step) != napi_ok) ||
        !(step >= 1 && step <= 32 && step == std::floor(step)) ||
        !(frames >= 1 && frames <= UINT32_MAX && frames == std::floor(frames)) ||
        !(frame >= 0 && frame <= UINT32_MAX && frame == std::floor(frame))) {
        napi_throw_type_error(env, nullptr, "Expected disjoint Float64Arrays, a frame and a batch size");
    } else if (!vanta_sample(input.data, input.count, output.data, output.count, frame, size_t(frames), step)) {
        napi_throw_range_error(env, nullptr, "Invalid motion buffer");
    }
    return nullptr;
}

NAPI_MODULE_INIT() {
    napi_value fn;
    if (napi_create_function(env, "sample", NAPI_AUTO_LENGTH, sample, nullptr, &fn) != napi_ok ||
        napi_set_named_property(env, exports, "sample", fn) != napi_ok) return nullptr;
    return exports;
}
