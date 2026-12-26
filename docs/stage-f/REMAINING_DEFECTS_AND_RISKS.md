# AFTER HOURS — Remaining Defects and Risks (Stage F)

## Known Risks & Considerations
- **Network Latency / WebSocket Reconnects:** In poor mobile cellular conditions, WebSocket reconnection relies on graceful polling fallback; users should be advised to maintain stable connectivity.
- **Physical Device Variations:** While simulated viewports and automated tests cover 6–20 player scale and layout constraints, final physical device QA on diverse iOS/Android form factors is recommended.
