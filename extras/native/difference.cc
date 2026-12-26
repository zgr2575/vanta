#if !defined(__x86_64__) && !defined(_M_X64)
#error "The optional pixel comparison accelerator requires x64. Vanta runs without it."
#endif
#define NAPI_VERSION 8
#include <node_api.h>
#include <emmintrin.h>
#include <algorithm>
#include <bit>
#include <cmath>
#include <cstdint>
#include <cstring>

// SSE2 is part of the x86-64 baseline. All loads and stores may be unaligned.
struct Bytes {
    uint8_t *p = nullptr;
    size_t length = 0;
    bool read(napi_env env, napi_value arg) {
        napi_typedarray_type type;
        void *data;
        if (napi_get_typedarray_info(env, arg, &type, &length, &data, nullptr, nullptr) != napi_ok ||
            type != napi_uint8_array || !data || !length) return false;
        p = static_cast<uint8_t *>(data);
        return true;
    }
    bool overlaps(const Bytes& other) const {
        const auto a = reinterpret_cast<uintptr_t>(p), b = reinterpret_cast<uintptr_t>(other.p);
        return a <= b ? b - a < length : a - b < other.length;
    }
};
struct Result {
    uint32_t count = 0, x = UINT32_MAX, y = UINT32_MAX, right = 0, bottom = 0;
    void add(uint32_t row, uint32_t begin, uint32_t end, uint32_t n) {
        count += n;
        x = std::min(x, begin);
        right = std::max(right, end);
        y = std::min(y, row);
        bottom = row + 1;
    }
};

template<bool thresholded>
inline __m128i same4(const uint8_t* a, const uint8_t* b, __m128i limit, __m128i& translucent) {
    const auto l = _mm_loadu_si128(reinterpret_cast<const __m128i*>(a));
    const auto r = _mm_loadu_si128(reinterpret_cast<const __m128i*>(b));
    const auto equal = _mm_cmpeq_epi32(l, r);
    if constexpr (!thresholded) {
        return equal;
    } else {
        // A changed pixel with either alpha < 255 needs Skia's straight RGBA.
        const auto alpha = _mm_andnot_si128(_mm_and_si128(l, r), _mm_set1_epi32(-16777216));
        translucent = _mm_or_si128(translucent, _mm_andnot_si128(equal, alpha));
        const auto diff = _mm_or_si128(_mm_subs_epu8(l, r), _mm_subs_epu8(r, l));
        return _mm_cmpeq_epi32(_mm_subs_epu8(diff, limit), _mm_setzero_si128());
    }
}

// The JS wrapper has already checked for a byte-identical frame. Return false
// to let the reference path recompute the entire mask, including readbacks.
template<bool thresholded>
bool scan(const Bytes& a, const Bytes& b, Bytes mask, uint32_t width, uint32_t threshold, Result& out) {
    const auto limit = _mm_set1_epi8(static_cast<char>(threshold));
    const auto height = static_cast<uint32_t>(mask.length / width);
    const auto stride = size_t(width) * 4;
    std::memset(mask.p, 0, mask.length);
    for (uint32_t row = 0; row < height; ++row) {
        const auto l = a.p + row * stride, r = b.p + row * stride;
        if (!std::memcmp(l, r, stride)) continue;
        const auto m = mask.p + size_t(row) * width;
        uint32_t x = 0;
        for (; width - x >= 16; x += 16) {
            const auto p = l + size_t(x) * 4, q = r + size_t(x) * 4;
            auto trans = _mm_setzero_si128();
            const auto s0 = same4<thresholded>(p, q, limit, trans);
            const auto s1 = same4<thresholded>(p + 16, q + 16, limit, trans);
            const auto s2 = same4<thresholded>(p + 32, q + 32, limit, trans);
            const auto s3 = same4<thresholded>(p + 48, q + 48, limit, trans);
            if constexpr (thresholded) {
                if (_mm_movemask_epi8(_mm_cmpeq_epi32(trans, _mm_setzero_si128())) != 0xffff) return false;
            }
            const auto same = _mm_packs_epi16(_mm_packs_epi32(s0, s1), _mm_packs_epi32(s2, s3));
            const unsigned changes = _mm_movemask_epi8(same) ^ 0xffff;
            if (!changes) continue;
            _mm_storeu_si128(reinterpret_cast<__m128i*>(m + x), _mm_andnot_si128(same, _mm_set1_epi8(1)));
            if (changes == 0xffff) out.add(row, x, x + 16, 16);
            else out.add(row, x + std::countr_zero(changes), x + std::bit_width(changes), std::popcount(changes));
        }
        for (; x < width; ++x) {
            const auto p = l + size_t(x) * 4, q = r + size_t(x) * 4;
            if (!std::memcmp(p, q, 4)) continue;
            if constexpr (thresholded) {
                if (p[3] != 255 || q[3] != 255) return false;
                if (std::abs(p[0] - q[0]) <= int(threshold) &&
                    std::abs(p[1] - q[1]) <= int(threshold) &&
                    std::abs(p[2] - q[2]) <= int(threshold)) continue;
            }
            m[x] = 1;
            out.add(row, x, x + 1, 1);
        }
    }
    return true;
}

static bool field(napi_env env, napi_value obj, const char* key, uint32_t n) {
    napi_value value;
    return napi_create_uint32(env, n, &value) == napi_ok &&
           napi_set_named_property(env, obj, key, value) == napi_ok;
}
static napi_value difference(napi_env env, napi_callback_info info) {
    size_t argc = 5;
    napi_value args[5];
    Bytes a, b, mask;
    double w, t;
    if (napi_get_cb_info(env, info, &argc, args, nullptr, nullptr) != napi_ok || argc != 5 ||
        !a.read(env, args[0]) || !b.read(env, args[1]) || !mask.read(env, args[2]) ||
        napi_get_value_double(env, args[3], &w) != napi_ok ||
        napi_get_value_double(env, args[4], &t) != napi_ok ||
        !(w >= 1 && w <= UINT32_MAX && w == std::floor(w)) ||
        !(t >= 0 && t <= 255 && t == std::floor(t)) ||
        mask.length > UINT32_MAX || mask.length % uint32_t(w) ||
        mask.length * 4 != a.length || a.length != b.length || mask.overlaps(a) || mask.overlaps(b)) {
        napi_throw_type_error(env, nullptr, "Expected RGBA byte arrays, disjoint byte mask, row width, threshold");
        return nullptr;
    }
    Result result;
    const bool ok = t == 0 ? scan<false>(a, b, mask, uint32_t(w), 0, result)
                           : scan<true>(a, b, mask, uint32_t(w), uint32_t(t), result);
    napi_value value, bounds;
    if (!ok) {
        napi_get_undefined(env, &value);
    } else if (!result.count) {
        napi_get_null(env, &value);
    } else if (napi_create_object(env, &value) != napi_ok || napi_create_object(env, &bounds) != napi_ok ||
               !field(env, value, "count", result.count) ||
               !field(env, bounds, "x", result.x) || !field(env, bounds, "y", result.y) ||
               !field(env, bounds, "width", result.right - result.x) ||
               !field(env, bounds, "height", result.bottom - result.y) ||
               napi_set_named_property(env, value, "bounds", bounds) != napi_ok) {
        napi_throw_error(env, nullptr, "Cannot return difference bounds");
        return nullptr;
    }
    return value;
}
NAPI_MODULE_INIT() {
    napi_value fn;
    if (napi_create_function(env, "difference", NAPI_AUTO_LENGTH, difference, nullptr, &fn) != napi_ok ||
        napi_set_named_property(env, exports, "difference", fn) != napi_ok) return nullptr;
    return exports;
}
