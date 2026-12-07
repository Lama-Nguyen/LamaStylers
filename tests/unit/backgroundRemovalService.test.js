import { describe, expect, it, vi } from 'vitest'

import {
  isBackgroundRemovalSupported,
  mapRemovalProgress,
  removeBackgroundLocal,
} from '../../src/services/backgroundRemovalService.js'

const makePngBlob = () => new Blob(['fake-png-bytes'], { type: 'image/png' })
const makeJpgFile = () =>
  new File(['fake-jpg-bytes'], 'ao-thun.jpg', { type: 'image/jpeg' })

describe('backgroundRemovalService (tách nền miễn phí trên trình duyệt)', () => {
  it('trả về file PNG trong suốt khi tách nền thành công', async () => {
    const loader = () =>
      Promise.resolve({ removeBackground: () => Promise.resolve(makePngBlob()) })
    const result = await removeBackgroundLocal(makeJpgFile(), { loader })
    expect(result.success).toBe(true)
    expect(result.file).toBeInstanceOf(File)
    expect(result.file.type).toBe('image/png')
    expect(result.file.name).toBe('ao-thun-cutout.png')
    expect(result.blob.size).toBeGreaterThan(0)
  })

  it('map tiến trình: fetch → đang tải model, compute → đang tách nền', async () => {
    const seen = []
    const loader = () =>
      Promise.resolve({
        removeBackground: (_file, config) => {
          config.progress('fetch:https://staticimgly.com/model.onnx', 20, 40)
          config.progress('compute:inference', 1, 1)
          return Promise.resolve(makePngBlob())
        },
      })
    const result = await removeBackgroundLocal(makeJpgFile(), {
      loader,
      onProgress: (p) => seen.push(p),
    })
    expect(result.success).toBe(true)
    expect(seen).toEqual([
      { phase: 'downloading', percent: 50 },
      { phase: 'processing', percent: 100 },
    ])
  })

  it('mapRemovalProgress: total không có thì percent là null', () => {
    expect(mapRemovalProgress('fetch:x', 1, 0)).toEqual({ phase: 'downloading', percent: null })
    expect(mapRemovalProgress('compute:mask', 1, 4)).toEqual({ phase: 'processing', percent: 25 })
  })

  it('loader lỗi → trả lỗi thân thiện, KHÔNG throw (UI giữ ảnh gốc)', async () => {
    const loader = () => Promise.reject(new Error('Failed to fetch'))
    const result = await removeBackgroundLocal(makeJpgFile(), { loader })
    expect(result.success).toBe(false)
    expect(result.error).toMatch(/giữ nguyên/)
  })

  it('thư viện tách nền lỗi → trả lỗi thân thiện, KHÔNG throw', async () => {
    const loader = () =>
      Promise.resolve({ removeBackground: () => Promise.reject(new Error('WASM crashed')) })
    const result = await removeBackgroundLocal(makeJpgFile(), { loader })
    expect(result.success).toBe(false)
    expect(result.error).toMatch(/Không tách được nền/)
  })

  it('thư viện trả blob rỗng → coi như lỗi, giữ ảnh gốc', async () => {
    const loader = () =>
      Promise.resolve({ removeBackground: () => Promise.resolve(new Blob([])) })
    const result = await removeBackgroundLocal(makeJpgFile(), { loader })
    expect(result.success).toBe(false)
  })

  it('quá timeout → lỗi quá lâu, KHÔNG treo', async () => {
    const loader = () => new Promise(() => {})
    const result = await removeBackgroundLocal(makeJpgFile(), { loader, timeoutMs: 20 })
    expect(result.success).toBe(false)
    expect(result.error).toMatch(/quá lâu/)
  })

  it('chưa chọn ảnh → lỗi rõ ràng, không gọi loader', async () => {
    const loader = vi.fn(() => Promise.resolve({}))
    const result = await removeBackgroundLocal(null, { loader })
    expect(result.success).toBe(false)
    expect(loader).not.toHaveBeenCalled()
  })

  it('isBackgroundRemovalSupported() trả false khi không có window (Node test)', () => {
    expect(isBackgroundRemovalSupported()).toBe(false)
  })

  it('(v3.1.16) lỗi mạng lần đầu → thử lại 1 lần rồi thành công', async () => {
    let calls = 0
    const loader = () => {
      calls++
      if (calls === 1) return Promise.reject(new Error('Failed to fetch'))
      return Promise.resolve({ removeBackground: () => Promise.resolve(makePngBlob()) })
    }
    const result = await removeBackgroundLocal(makeJpgFile(), { loader })
    expect(result.success).toBe(true)
    expect(calls).toBe(2)
  })

  it('(v3.1.20) dùng CPU (đường đã kiểm chứng) thay vì GPU (đường WebGPU lỗi ở trình duyệt thật)', async () => {
    let seenConfig = null
    const loader = () =>
      Promise.resolve({
        removeBackground: (_file, config) => {
          seenConfig = config
          return Promise.resolve(makePngBlob())
        },
      })
    const result = await removeBackgroundLocal(makeJpgFile(), { loader })
    expect(result.success).toBe(true)
    expect(seenConfig.device).toBe('cpu')
    expect(seenConfig.model).toBe('isnet_quint8')
  })

  it('(v3.1.17) tự host model + WASM cùng app (publicPath /bg-removal/) thay vì tải từ staticimgly.com', async () => {
    let seenConfig = null
    const loader = () =>
      Promise.resolve({
        removeBackground: (_file, config) => {
          seenConfig = config
          return Promise.resolve(makePngBlob())
        },
      })
    const result = await removeBackgroundLocal(makeJpgFile(), { loader })
    expect(result.success).toBe(true)
    // publicPath phải là URL tuyệt đối (thư viện dùng new URL(...,
    // publicPath)); ở môi trường test không có window.location.origin thật
    // nên chỉ cần kết thúc đúng bằng /bg-removal/.
    expect(seenConfig.publicPath.endsWith('/bg-removal/')).toBe(true)
  })
})
