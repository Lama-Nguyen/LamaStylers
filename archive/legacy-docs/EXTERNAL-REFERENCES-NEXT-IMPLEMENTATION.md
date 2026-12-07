# External references for requested implementation

- Netlify Background Functions official docs: https://docs.netlify.com/build/functions/background-functions/
  - Set background mode through `config.background = true` (modern API) or filename `-background` (legacy supported).
  - Caller receives HTTP 202 immediately; background function has up to 15 minutes; no response streaming. Netlify docs state failed invocations retry after one minute and then two minutes. This creates duplicate/retry risk; job processing must be idempotent and durable.
- WeatherAPI.com official docs: https://www.weatherapi.com/docs/
  - HTTPS base `https://api.weatherapi.com/v1`; calls use a WeatherAPI key and `q` location query; current endpoint example `current.json?key=...&q=London`.
  - API supports current weather and forecast; key should be protected, so source code should proxy from server function, not embed a secret in Vite client. Need inspect exact required forecast parameters/plan before implementation.
