import { defineConfig } from 'vite'

export default defineConfig({
  test: {
    environment: 'node',
    globals: false,
    // Timeout dài hơn mặc định (5s) cho integration test — race condition
    // test gọi 2 request song song + Firestore Emulator round-trip có thể
    // chậm hơn unit test thuần.
    testTimeout: 15_000,
    include: [
      'tests/unit/**/*.test.js',
      'tests/integration/**/*.test.js',
    ],
  },
})
