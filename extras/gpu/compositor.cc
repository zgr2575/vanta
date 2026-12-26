#ifndef _WIN32
#error "The optional Direct3D compositor requires Windows. Vanta runs without it."
#endif
#define NAPI_VERSION 8
#define WIN32_LEAN_AND_MEAN
#include <node_api.h>
#include <d3d11.h>
#include <d3dcompiler.h>
#include <wrl/client.h>
#include <cmath>
#include <cstring>
#include <memory>

using Microsoft::WRL::ComPtr;

// One instance per clipped, opaque rectangle, in painter's order. Integer
// bounds are pixel edges. The rasterizer samples at pixel centers.
constexpr char shader[] = R"(
cbuffer Frame { float2 scale; };
struct Varyings {
    float4 position : SV_Position;
    nointerpolation float4 color : COLOR;
};
Varyings vertex(uint4 box : BOX, float4 color : COLOR, uint id : SV_VertexID) {
    float2 corner = float2((id & 1) ? box.z : box.x, (id & 2) ? box.w : box.y);
    Varyings output;
    output.position = float4(corner * scale + float2(-1, 1), 0, 1);
    output.color = color;
    return output;
}
float4 pixel(Varyings input) : SV_Target { return input.color; }
)";

constexpr UINT stride = 5 * sizeof(uint32_t);
constexpr UINT maxRects = 65536;
constexpr napi_type_tag tag = {0x301a6d1d80fc4d9b, 0x972fee911d723e92};

struct Compositor {
    UINT width, height, capacity;
    float clear[4];
    DXGI_ADAPTER_DESC1 adapter;
    ComPtr<ID3D11DeviceContext> context;
    ComPtr<ID3D11Texture2D> target, staging;
    ComPtr<ID3D11RenderTargetView> view;
    ComPtr<ID3D11Buffer> instances;

    bool init(UINT w, UINT h, UINT background, UINT limit) {
        width = w;
        height = h;
        capacity = limit;
        for (int i = 0; i < 4; i++) clear[i] = ((background >> (8 * i)) & 255) / 255.0f;
        ComPtr<ID3D11Device> device;
        D3D_FEATURE_LEVEL level = D3D_FEATURE_LEVEL_11_0;
        if (FAILED(D3D11CreateDevice(nullptr, D3D_DRIVER_TYPE_HARDWARE, nullptr, 0,
            &level, 1, D3D11_SDK_VERSION, &device, nullptr, &context))) return false;
        ComPtr<IDXGIDevice> dxgi;
        ComPtr<IDXGIAdapter> gpu;
        ComPtr<IDXGIAdapter1> info;
        if (FAILED(device.As(&dxgi)) || FAILED(dxgi->GetAdapter(&gpu)) || FAILED(gpu.As(&info)) ||
            FAILED(info->GetDesc1(&adapter)) || (adapter.Flags & DXGI_ADAPTER_FLAG_SOFTWARE)) return false;

        D3D11_TEXTURE2D_DESC texture = {};
        texture.Width = w;
        texture.Height = h;
        texture.MipLevels = texture.ArraySize = texture.SampleDesc.Count = 1;
        texture.Format = DXGI_FORMAT_R8G8B8A8_UNORM;
        texture.BindFlags = D3D11_BIND_RENDER_TARGET;
        if (FAILED(device->CreateTexture2D(&texture, nullptr, &target)) ||
            FAILED(device->CreateRenderTargetView(target.Get(), nullptr, &view))) return false;
        texture.BindFlags = 0;
        texture.Usage = D3D11_USAGE_STAGING;
        texture.CPUAccessFlags = D3D11_CPU_ACCESS_READ;
        if (FAILED(device->CreateTexture2D(&texture, nullptr, &staging))) return false;

        ComPtr<ID3DBlob> vs, ps;
        ComPtr<ID3D11VertexShader> vertex;
        ComPtr<ID3D11PixelShader> pixel;
        ComPtr<ID3D11InputLayout> layout;
        const D3D11_INPUT_ELEMENT_DESC inputs[] = {
            {"BOX", 0, DXGI_FORMAT_R32G32B32A32_UINT, 0, 0, D3D11_INPUT_PER_INSTANCE_DATA, 1},
            {"COLOR", 0, DXGI_FORMAT_R8G8B8A8_UNORM, 0, 16, D3D11_INPUT_PER_INSTANCE_DATA, 1},
        };
        if (FAILED(D3DCompile(shader, sizeof(shader) - 1, nullptr, nullptr, nullptr,
                              "vertex", "vs_5_0", 0, 0, &vs, nullptr)) ||
            FAILED(D3DCompile(shader, sizeof(shader) - 1, nullptr, nullptr, nullptr,
                              "pixel", "ps_5_0", 0, 0, &ps, nullptr)) ||
            FAILED(device->CreateVertexShader(vs->GetBufferPointer(), vs->GetBufferSize(), nullptr, &vertex)) ||
            FAILED(device->CreatePixelShader(ps->GetBufferPointer(), ps->GetBufferSize(), nullptr, &pixel)) ||
            FAILED(device->CreateInputLayout(inputs, 2, vs->GetBufferPointer(), vs->GetBufferSize(), &layout)))
            return false;

        const float scale[4] = {2.0f / w, -2.0f / h};
        D3D11_SUBRESOURCE_DATA data = {scale};
        D3D11_BUFFER_DESC buffer = {};
        buffer.BindFlags = D3D11_BIND_CONSTANT_BUFFER;
        buffer.ByteWidth = sizeof(scale);
        buffer.Usage = D3D11_USAGE_IMMUTABLE;
        ComPtr<ID3D11Buffer> constants;
        if (FAILED(device->CreateBuffer(&buffer, &data, &constants))) return false;
        buffer.BindFlags = D3D11_BIND_VERTEX_BUFFER;
        buffer.ByteWidth = limit * stride;
        buffer.Usage = D3D11_USAGE_DYNAMIC;
        buffer.CPUAccessFlags = D3D11_CPU_ACCESS_WRITE;
        if (FAILED(device->CreateBuffer(&buffer, nullptr, &instances))) return false;

        // The context holds references to bound state for the entire movie.
        const UINT offset = 0;
        const D3D11_VIEWPORT viewport = {0, 0, float(w), float(h), 0, 1};
        context->IASetInputLayout(layout.Get());
        context->IASetPrimitiveTopology(D3D11_PRIMITIVE_TOPOLOGY_TRIANGLESTRIP);
        context->IASetVertexBuffers(0, 1, instances.GetAddressOf(), &stride, &offset);
        context->VSSetConstantBuffers(0, 1, constants.GetAddressOf());
        context->VSSetShader(vertex.Get(), nullptr, 0);
        context->PSSetShader(pixel.Get(), nullptr, 0);
        context->RSSetViewports(1, &viewport);
        context->OMSetRenderTargets(1, view.GetAddressOf(), nullptr);
        return true;
    }

    bool draw(const void* commands, UINT count, uint8_t* pixels) {
        D3D11_MAPPED_SUBRESOURCE map;
        context->ClearRenderTargetView(view.Get(), clear);
        if (count) {
            if (FAILED(context->Map(instances.Get(), 0, D3D11_MAP_WRITE_DISCARD, 0, &map))) return false;
            std::memcpy(map.pData, commands, count * stride);
            context->Unmap(instances.Get(), 0);
            context->DrawInstanced(4, count, 0, 0);
        }
        context->CopyResource(staging.Get(), target.Get());
        if (FAILED(context->Map(staging.Get(), 0, D3D11_MAP_READ, 0, &map))) return false;
        auto row = static_cast<const uint8_t*>(map.pData);
        for (UINT y = 0; y < height; y++) {
            std::memcpy(pixels, row, width * 4);
            pixels += width * 4;
            row += map.RowPitch;
        }
        context->Unmap(staging.Get(), 0);
        return true;
    }
};

static bool integer(napi_env env, napi_value arg, UINT max, UINT& out) {
    double n;
    if (napi_get_value_double(env, arg, &n) != napi_ok || !(n >= 0 && n <= max && n == std::floor(n))) return false;
    out = UINT(n);
    return true;
}

static void finalize(napi_env, void* data, void*) {
    delete static_cast<Compositor*>(data);
}

static bool valid(napi_env env, napi_value self) {
    bool ok;
    return napi_check_object_type_tag(env, self, &tag, &ok) == napi_ok && ok;
}

static napi_value close(napi_env env, napi_callback_info info) {
    napi_value self;
    void* data;
    if (napi_get_cb_info(env, info, nullptr, nullptr, &self, nullptr) != napi_ok || !valid(env, self)) {
        napi_throw_type_error(env, nullptr, "Expected a GPU compositor");
        return nullptr;
    }
    if (napi_remove_wrap(env, self, &data) == napi_ok) finalize(env, data, nullptr);
    return nullptr;
}

// The upload and readback are synchronous memcpy operations. Reject buffers
// another worker could access during either transfer.
static bool privateArray(napi_env env, napi_value value, napi_typedarray_type expected, size_t& length, void*& data) {
    napi_value buffer;
    napi_typedarray_type type;
    bool ordinary;
    return napi_get_typedarray_info(env, value, &type, &length, &data, &buffer, nullptr) == napi_ok &&
           type == expected && napi_is_arraybuffer(env, buffer, &ordinary) == napi_ok && ordinary;
}

static napi_value draw(napi_env env, napi_callback_info info) {
    size_t argc = 3, words, bytes;
    napi_value args[3], self;
    void *data, *commands, *dst;
    UINT count;
    if (napi_get_cb_info(env, info, &argc, args, &self, nullptr) != napi_ok || !valid(env, self) ||
        napi_unwrap(env, self, &data) != napi_ok || !data) {
        napi_throw_type_error(env, nullptr, "Expected an open GPU compositor");
        return nullptr;
    }
    auto gpu = static_cast<Compositor*>(data);
    if (argc != 3 || !integer(env, args[1], gpu->capacity, count) ||
        !privateArray(env, args[0], napi_uint32_array, words, commands) || words < count * 5 || (count && !commands) ||
        !privateArray(env, args[2], napi_uint8_array, bytes, dst) || !dst || bytes != size_t(gpu->width) * gpu->height * 4) {
        napi_throw_type_error(env, nullptr, "Expected unshared uint32 rectangles, count and an unshared RGBA frame buffer");
        return nullptr;
    }
    if (!gpu->draw(commands, count, static_cast<uint8_t*>(dst))) {
        napi_throw_error(env, nullptr, "Direct3D 11 frame transfer failed");
    }
    return nullptr;
}

static napi_value create(napi_env env, napi_callback_info info) {
    size_t argc = 4;
    napi_value args[4], self, adapter;
    UINT w, h, color, capacity;
    if (napi_get_cb_info(env, info, &argc, args, nullptr, nullptr) != napi_ok || argc != 4 ||
        !integer(env, args[0], 16384, w) || !w || !integer(env, args[1], 16384, h) || !h ||
        !integer(env, args[2], UINT32_MAX, color) || !integer(env, args[3], maxRects, capacity) || !capacity) {
        napi_throw_type_error(env, nullptr, "Expected valid frame dimensions, background and rectangle capacity");
        return nullptr;
    }
    std::unique_ptr<Compositor> gpu(new (std::nothrow) Compositor);
    if (!gpu || !gpu->init(w, h, color, capacity)) {
        napi_throw_error(env, nullptr, "Cannot initialize the Direct3D 11 hardware compositor");
        return nullptr;
    }
    const napi_property_descriptor methods[] = {
        {"draw", nullptr, draw, nullptr, nullptr, nullptr, napi_default_method, nullptr},
        {"close", nullptr, close, nullptr, nullptr, nullptr, napi_default_method, nullptr},
    };
    if (napi_create_object(env, &self) != napi_ok ||
        napi_create_string_utf16(env, reinterpret_cast<const char16_t*>(gpu->adapter.Description),
                                 NAPI_AUTO_LENGTH, &adapter) != napi_ok ||
        napi_set_named_property(env, self, "adapter", adapter) != napi_ok ||
        napi_define_properties(env, self, 2, methods) != napi_ok ||
        napi_type_tag_object(env, self, &tag) != napi_ok ||
        napi_wrap(env, self, gpu.get(), finalize, nullptr, nullptr) != napi_ok) {
        napi_throw_error(env, nullptr, "Cannot wrap the GPU compositor");
        return nullptr;
    }
    gpu.release();
    return self;
}

NAPI_MODULE_INIT() {
    napi_value fn;
    if (napi_create_function(env, "create", NAPI_AUTO_LENGTH, create, nullptr, &fn) != napi_ok ||
        napi_set_named_property(env, exports, "create", fn) != napi_ok) return nullptr;
    return exports;
}
