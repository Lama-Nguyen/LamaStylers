import { describe, expect, test } from 'vitest'

import router from '../../api/[route].ts'

// Mock res hỗ trợ cả 2 kiểu handler dùng trong project:
// - res.status(code).json(obj) (health, withAuth, 404 của router)
// - res.setHeader(k, v) + res.status(code).end(body) (sendResult)
function createMockRes() {
  const res = {
    statusCode: 200,
    headers: {},
    body: undefined,
    status(code) {
      this.statusCode = code
      return this
    },
    setHeader(k, v) {
      this.headers[k] = v
      return this
    },
    json(obj) {
      this.body = obj
      return this
    },
    end(data) {
      if (data !== undefined && data !== '') {
        try {
          this.body = JSON.parse(data)
        } catch {
          this.body = data
        }
      }
      return this
    },
  }
  return res
}

function mockReq(route) {
  return {
    method: 'GET',
    url: `/api/${route}`,
    headers: {},
    query: { route },
  }
}

describe('api/[route].ts — single-function router (Vercel Hobby 12-function limit)', () => {
  test('unknown route trả 404 JSON', async () => {
    const res = createMockRes()
    await router(mockReq('khong-co-route-nay'), res)
    expect(res.statusCode).toBe(404)
    expect(res.body).toEqual({ error: 'Not found' })
  })

  test('route rỗng trả 404 JSON', async () => {
    const res = createMockRes()
    await router({ method: 'GET', url: '/api/', headers: {}, query: {} }, res)
    expect(res.statusCode).toBe(404)
    expect(res.body).toEqual({ error: 'Not found' })
  })

  test('route là array thì lấy phần tử đầu', async () => {
    const res = createMockRes()
    await router(
      { method: 'GET', url: '/api/health', headers: {}, query: { route: ['health', 'x'] } },
      res,
    )
    expect([200, 503]).toContain(res.statusCode)
    expect(res.body.status).toBeDefined()
  })

  test('health route trả response (200 ok hoặc 503 degraded khi thiếu env)', async () => {
    const res = createMockRes()
    await router(mockReq('health'), res)
    expect([200, 503]).toContain(res.statusCode)
    expect(res.body).toHaveProperty('status')
    expect(res.body).toHaveProperty('checks')
  })

  test('getWardrobe không auth không crash, không trả success', async () => {
    const res = createMockRes()
    await router(mockReq('getWardrobe'), res)
    // withAuth chỉ nhận POST nên GET trả 405; POST không token trả 401.
    // Cả hai đều là error JSON, không phải success.
    expect([401, 405]).toContain(res.statusCode)
    expect(res.body).toHaveProperty('error')
    expect(res.body).not.toHaveProperty('items')
  })
})
