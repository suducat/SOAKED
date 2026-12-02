# SOAKED! 联机线路诊断

## 关闭 VPN 后检查正式服务

用 Node.js 22 或更新版本，在两台设备分别运行。记录哪台设备、是否开启 VPN，以及第一个失败阶段。

```sh
node tools/probe-room.mjs
```

| 第一处失败 | 含义 |
| --- | --- |
| DNS | 系统解析未返回 Worker 地址。先记录系统错误。 |
| TCP | 地址已解析，但无法建立到 443 端口的连接。 |
| TLS | TCP 已建立，但证书验证或 TLS 握手失败。 |
| HTTPS | 预期返回 426，表示该路由要求升级为 WebSocket。5xx 需要对照 Cloudflare 日志。 |
| WebSocket upgrade | 普通 HTTPS 可达，但升级连接失败。浏览器开发者工具的 Network → WS 可进一步查看 HTTP 状态。 |
| Worker room welcome | 升级成功但服务未确认临时房间。记录关闭码并核对 Worker 日志。 |

若怀疑 IPv4/IPv6 路线不同，可分别用 `curl -4 -v --max-time 8 https://soaked-duel.shadow-king.workers.dev/room/create` 和 `curl -6 -v --max-time 8 https://soaked-duel.shadow-king.workers.dev/room/create` 对照。工具会创建一个短暂的测试房间，并立即关闭连接。

## 局域网负载测试

先下载 `public/lan-test.html` 到两台设备。退出 VPN，连接同一普通 Wi-Fi，在两边浏览器打开本地 HTML，按照页面提示交换邀请和应答。某些浏览器对本地文件限制较多，可在运行测试的电脑上用本地静态服务打开，或换桌面浏览器。访客 Wi-Fi 可能隔离设备，出现无法建链时请记录 ICE 状态。

每次只让一方发起测试。双方分别测 2048 和 4096 字节，各 30 秒，再用 8192 字节观察负载余量。默认 25 Hz 接近游戏的 20～30 Hz；2048 字节接近最近的游戏快照，4096 字节覆盖较大的样本。回显也保留相同长度，会产生双向负载。记录两边的 P95、未到达率和接收频率，并区分发端主动跳过。只有在目标设备上重复测得稳定的接收速率、低抖动和低丢包，才考虑接入游戏房间。

## 公网方案对照

- **Cloudflare Workers 自定义域名**。可以在现有 Worker 的域名设置中绑定一个自己管理的子域名，再用诊断脚本传入该域名。保留同一 Durable Object 和房间逻辑。若只有原 `workers.dev` 域名的解析、握手或可达性异常，自定义域名可能改善。两者仍走 Cloudflare 网络，无法先验保证 RTT 改善。
- **其他可达的 WebSocket 服务**。如果两种 Cloudflare 域名都无法稳定连通，用双方实际网络去比较可合法访问的托管 WebSocket 服务或 VPS 区域。先跑同样的 2–4 KiB × 25 Hz 双向探测，再评估房间状态、重连和配置迁移成本。
- **TURN**。只解决直连建立失败或直连路径差的问题，需要测试双方到 TURN 节点的可达性及 RTT。它无法替代打不开的房间入口；后续接入时应由服务端签发短期凭证。
