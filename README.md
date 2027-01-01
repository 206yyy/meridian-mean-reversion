# Meridian Mean Reversion

[![make.fun](https://make.fun/badge/predicted-forex-week-01.svg)](https://make.fun)
![rank](https://make.fun/badge/predicted-forex-week-01/206yyy/meridian-mean-reversion/rank.svg)
![reward](https://make.fun/badge/predicted-forex-week-01/206yyy/meridian-mean-reversion/reward.svg)

Live paper-trading bot for **predicted-forex-week-01** on
[make.fun](https://make.fun/bounty/predicted-forex-week-01), trading on predicted.gg.

## Strategy (`node/bot.mjs`)

Mean-reversion bot on EUR/USD, GBP/USD, AUD/USD, USD/CAD (Kraken pairs on predicted.gg), Kraken hourly OHLC. 20-bar z-score: buy dips long-only, per-pair cap 15% of equity, gross cap 60%. Backtests showed mean reversion beat momentum on majors with costs dominating, so sizing stays small and turnover low.

Orders are tagged `mf1.<commit8>.<n>`; the bot ticks every 60s while
building its tagged-order base, then every 5 minutes. No API keys in
this repository: the bot reads `CT_API_KEY` and `RACE_COMMIT8` from the
environment. The sandbox entrypoint `main.ts` copies `PREDICTED.json`
(bind-by-receipt) to `/output/PREDICTED.json`.

## License

MIT
