import asyncio
import json
import os
from datetime import datetime, timedelta
from fastapi import FastAPI, WebSocket
from fastapi.middleware.cors import CORSMiddleware
import websockets
import httpx
import yfinance as yf
from yfinance.exceptions import YFRateLimitError
import time

FINNHUB_API_KEY = os.getenv("FINNHUB_API_KEY", "d6un5i1r01qig5455rsgd6un5i1r01qig5455rt0")
TICKERS = ["AAPL", "GOOGL", "MSFT", "AMZN", "NVDA", "META", "TSLA", "JPM"]

app = FastAPI()
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])

prices = {}
candles = {}
clients = set()

# Cache for API responses to avoid rate limiting
_history_cache = {}  # Format: {"symbol|period": {"timestamp": datetime, "data": response}}
_candles_cache = {}  # Format: {"symbol|period": {"timestamp": datetime, "data": response}}
CACHE_EXPIRY_MINUTES = 5  # Cache expires after 5 minutes


def _to_float(value, default=0.0):
    try:
        if value is None:
            return default
        return float(value)
    except (TypeError, ValueError):
        return default


def _get_cached_history(symbol, period):
    """Check if we have valid cached history data"""
    cache_key = f"{symbol}|{period}"
    if cache_key in _history_cache:
        cached = _history_cache[cache_key]
        if datetime.now() - cached["timestamp"] < timedelta(minutes=CACHE_EXPIRY_MINUTES):
            print(f"[cache] ✓ Using cached history for {symbol}/{period}")
            return cached["data"]
        else:
            del _history_cache[cache_key]  # Expired, remove it
    return None


def _cache_history(symbol, period, data):
    """Store response in cache"""
    cache_key = f"{symbol}|{period}"
    _history_cache[cache_key] = {
        "timestamp": datetime.now(),
        "data": data
    }
    print(f"[cache] ✓ Cached history for {symbol}/{period}")


def _get_cached_candles(symbol, period):
    """Check if we have valid cached candles data"""
    cache_key = f"{symbol}|{period}"
    if cache_key in _candles_cache:
        cached = _candles_cache[cache_key]
        if datetime.now() - cached["timestamp"] < timedelta(minutes=CACHE_EXPIRY_MINUTES):
            print(f"[cache] ✓ Using cached candles for {symbol}/{period}")
            return cached["data"]
        else:
            del _candles_cache[cache_key]  # Expired, remove it
    return None


def _cache_candles(symbol, period, data):
    """Store response in cache"""
    cache_key = f"{symbol}|{period}"
    _candles_cache[cache_key] = {
        "timestamp": datetime.now(),
        "data": data
    }
    print(f"[cache] ✓ Cached candles for {symbol}/{period}")


def _ensure_price_entry(symbol):
    entry = prices.get(symbol)
    if not isinstance(entry, dict):
        entry = {
            "current": 0.0,
            "previous_close": 0.0,
            "last_updated": None,
            "last_trade_at": None,
        }
        prices[symbol] = entry
    return entry


def _current_price_snapshot():
    snapshot = {}
    for ticker, entry in prices.items():
        if isinstance(entry, dict):
            snapshot[ticker] = _to_float(entry.get("current"), 0.0)
        else:
            snapshot[ticker] = _to_float(entry, 0.0)
    return snapshot


def get_bucket(timestamp_ms, interval_minutes=1):
    dt = datetime.utcfromtimestamp(timestamp_ms / 1000)
    minute = (dt.minute // interval_minutes) * interval_minutes
    return dt.replace(minute=minute, second=0, microsecond=0)


def update_candle(symbol, price, timestamp):
    bucket = get_bucket(timestamp)

    symbol_data = candles.setdefault(symbol, {}).setdefault("1m", {
        "current": None,
        "history": []
    })

    current = symbol_data["current"]

    if current is None:
        symbol_data["current"] = {
            "time": bucket.isoformat(),
            "open": price,
            "high": price,
            "low": price,
            "close": price
        }
        return

    if current["time"] == bucket.isoformat():
        current["high"] = max(current["high"], price)
        current["low"] = min(current["low"], price)
        current["close"] = price
    else:
        symbol_data["history"].append(current)
        symbol_data["history"] = symbol_data["history"][-100:]
        symbol_data["current"] = {
            "time": bucket.isoformat(),
            "open": price,
            "high": price,
            "low": price,
            "close": price
        }


async def fetch_initial_prices():
    async with httpx.AsyncClient() as client:
        tasks = [
            client.get(
                f"https://finnhub.io/api/v1/quote",
                params={"symbol": ticker, "token": FINNHUB_API_KEY}
            )
            for ticker in TICKERS
        ]
        responses = await asyncio.gather(*tasks, return_exceptions=True)

        for ticker, res in zip(TICKERS, responses):
            try:
                if res.status_code == 200:
                    data = res.json()
                    entry = _ensure_price_entry(ticker)
                    current = _to_float(data.get("c"), entry["current"])
                    previous_close = _to_float(data.get("pc"), entry["previous_close"])

                    entry["current"] = current
                    entry["previous_close"] = previous_close
                    entry["last_updated"] = datetime.utcnow().isoformat()
            except Exception:
                pass


async def refresh_prices():
    while True:
        await asyncio.sleep(60)
        await fetch_initial_prices()


async def listen_finnhub():
    while True:
        try:
            async with websockets.connect(f"wss://ws.finnhub.io?token={FINNHUB_API_KEY}") as ws:
                for ticker in TICKERS:
                    await ws.send(json.dumps({"type": "subscribe", "symbol": ticker}))

                async for msg in ws:
                    data = json.loads(msg)
                    if data.get("type") == "trade":
                        for trade in data.get("data", []):
                            symbol = trade["s"]
                            price = trade["p"]
                            timestamp = trade["t"]

                            entry = _ensure_price_entry(symbol)
                            entry["current"] = _to_float(price, entry["current"])
                            entry["last_updated"] = datetime.utcnow().isoformat()
                            entry["last_trade_at"] = datetime.utcfromtimestamp(timestamp / 1000).isoformat()
                            update_candle(symbol, price, timestamp)
        except Exception:
            await asyncio.sleep(2)


async def broadcast():
    while True:
        await asyncio.sleep(2)
        if clients and prices:
            # Keep websocket payload backward compatible for existing clients.
            msg = json.dumps(_current_price_snapshot())
            for client in list(clients):
                try:
                    await client.send_text(msg)
                except Exception:
                    clients.discard(client)


@app.on_event("startup")
async def startup():
    await fetch_initial_prices()
    asyncio.create_task(listen_finnhub())
    asyncio.create_task(refresh_prices())
    asyncio.create_task(broadcast())


@app.websocket("/ws/prices")
async def ws_endpoint(websocket: WebSocket):
    await websocket.accept()
    clients.add(websocket)
    try:
        if prices:
            await websocket.send_text(json.dumps(_current_price_snapshot()))
        while True:
            await websocket.receive_text()
    except Exception:
        pass
    finally:
        clients.discard(websocket)


@app.get("/price/{ticker}")
async def get_price(ticker: str):
    symbol = ticker.upper()
    entry = prices.get(symbol, {})
    if not isinstance(entry, dict):
        entry = {"current": _to_float(entry, 0.0), "previous_close": 0.0, "last_updated": None}

    current = _to_float(entry.get("current"), 0.0)
    previous_close = _to_float(entry.get("previous_close"), 0.0)
    change = current - previous_close
    change_percent = (change / previous_close) * 100 if previous_close else 0.0

    return {
        "ticker": symbol,
        "price": current,
        "previous_close": previous_close,
        "change": change,
        "change_percent": change_percent,
        "last_updated": entry.get("last_updated"),
    }


@app.get("/candles/{ticker}")
async def get_candles(ticker: str):
    symbol_data = candles.get(ticker.upper(), {}).get("1m", {})
    history = symbol_data.get("history", [])
    current = symbol_data.get("current")
    result = history.copy()
    if current:
        result.append(current)
    return result


def _get_intervals_for_period(period: str) -> list:
    """
    Map yfinance period to recommended intervals.
    Returns list of intervals to try in order.
    """
    period_lower = period.lower()
    
    # Period -> intervals mapping
    # yfinance supports: 1m, 5m, 15m, 30m, 60m, 1h, 1d, 1wk, 1mo, 3mo
    period_intervals_map = {
        "1d": ["5m", "1m", "60m"],           # Intraday data for 1 day
        "5d": ["1d", "60m", "30m", "5m"],    # 5 days, use daily or hourly
        "1mo": ["1d", "5d"],                 # 1 month, use daily
        "3mo": ["1d"],                       # 3 months, use daily
        "6mo": ["1d"],                       # 6 months, use daily
        "1y": ["1d"],                        # 1 year, use daily
        "2y": ["1d"],                        # 2 years, use daily
        "5y": ["1d"],                        # 5 years, use daily
        "10y": ["1d", "1wk"],                # 10 years, use daily or weekly
        "ytd": ["1d"],                       # Year to date, use daily
        "max": ["1d", "1wk"],                # All available data
    }
    
    return period_intervals_map.get(period_lower, ["1d", "1h", "5m"])


def _generate_fallback_history(symbol: str, data_points: int = 20) -> list:
    """Generate minimal mock historical data for fallback."""
    from datetime import datetime, timedelta
    
    today = datetime.utcnow().date()
    base_price = 150.0
    response = []
    
    for i in range(data_points):
        date = today - timedelta(days=data_points - i)
        price = base_price + (i * 0.5)  # Gradual uptrend
        
        response.append({
            "time": date.isoformat(),
            "price": price,
        })
    
    print(f"[yf-history] {symbol} - Returning FALLBACK data ({len(response)} points)")
    return response


def _generate_fallback_candles(symbol: str, data_points: int = 20) -> list:
    """Generate minimal mock candlestick data for fallback."""
    from datetime import datetime, timedelta
    
    today = datetime.utcnow().date()
    base_price = 150.0
    response = []
    
    for i in range(data_points):
        date = today - timedelta(days=data_points - i)
        open_price = base_price + (i * 0.5)
        close_price = open_price + (i % 2) * 0.3  # Alternating up/down
        
        response.append({
            "time": date.isoformat(),
            "open": open_price,
            "high": max(open_price, close_price) + 0.5,
            "low": min(open_price, close_price) - 0.5,
            "close": close_price,
        })
    
    print(f"[yf-candles] {symbol} - Returning FALLBACK data ({len(response)} candles)")
    return response


@app.get("/yf-history/{ticker}")
async def get_yf_history(ticker: str, period: str = "1mo", interval: str = None):
    """
    Fetch historical price data from yfinance.
    
    Args:
        ticker: Stock symbol (e.g., AAPL)
        period: Time period (1d, 5d, 1mo, 3mo, 6mo, 1y, 2y, 5y, 10y, ytd, max)
        interval: Data interval (1m, 5m, 15m, 30m, 60m, 1h, 1d, 1wk, 1mo)
                 If not provided, automatically selected based on period
    
    Returns:
        {
            "status": "success" | "fallback" | "error",
            "data": [...],
            "message": "...",
            "symbol": "...",
            "period": "...",
            "interval_used": "..."
        }
    """
    symbol = ticker.upper().strip()
    period = period.lower().strip()
    
    # Validate period
    valid_periods = ["1d", "5d", "1mo", "3mo", "6mo", "1y", "2y", "5y", "10y", "ytd", "max"]
    if period not in valid_periods:
        period = "1mo"  # Default to 1 month
    
    # Check cache first
    cached_response = _get_cached_history(symbol, period)
    if cached_response:
        return cached_response
    
    # Get intervals to try
    if interval:
        # If user specified interval, try it first, then fallback
        intervals_to_try = [interval.lower()] + _get_intervals_for_period(period)
    else:
        # Use recommended intervals for the period
        intervals_to_try = _get_intervals_for_period(period)
    
    # Remove duplicates while preserving order
    intervals_to_try = list(dict.fromkeys(intervals_to_try))
    
    print(f"[yf-history] ===== START =====")
    print(f"[yf-history] Fetching {symbol} period={period}")
    print(f"[yf-history] Trying intervals: {intervals_to_try}")

    last_error = None
    for selected_interval in intervals_to_try:
        try:
            print(f"[yf-history] >> Attempting {symbol} period={period} interval={selected_interval}")
            
            # Fetch data in thread to avoid blocking
            data = await asyncio.to_thread(
                lambda selected_int=selected_interval: yf.Ticker(symbol).history(
                    period=period,
                    interval=selected_int,
                    actions=False,
                )
            )
            
            print(f"[yf-history] >> Got response: type={type(data)}, empty={data.empty if hasattr(data, 'empty') else 'N/A'}")
            
            if data is None or data.empty:
                last_error = "No data returned from yfinance"
                print(f"[yf-history] >> ✗ No data for {selected_interval}")
                continue

            if "Close" not in data.columns:
                last_error = "Missing Close column"
                print(f"[yf-history] >> ✗ Missing Close column. Columns: {list(data.columns)}")
                continue

            close_series = data["Close"].dropna()
            print(f"[yf-history] >> Close series length: {len(close_series)}")
            
            if len(close_series) == 0:
                last_error = "No valid Close prices"
                print(f"[yf-history] >> ✗ No valid prices in Close")
                continue

            response = []
            for timestamp, price in close_series.items():
                if hasattr(timestamp, "to_pydatetime"):
                    iso_time = timestamp.to_pydatetime().isoformat()
                else:
                    iso_time = str(timestamp)

                response.append({
                    "time": iso_time,
                    "price": float(price),
                })

            # Ensure at least 2 data points
            if len(response) < 2:
                last_error = f"Insufficient data: {len(response)} point(s)"
                print(f"[yf-history] >> ✗ Too few points: {len(response)}")
                continue

            print(f"[yf-history] >> ✓ SUCCESS: {len(response)} points")
            result = {
                "status": "success",
                "data": response,
                "symbol": symbol,
                "period": period,
                "interval_used": selected_interval,
                "message": f"Loaded {len(response)} data points"
            }
            print(f"[yf-history] ===== SUCCESS =====")
            _cache_history(symbol, period, result)  # Cache the successful response
            return result

        except YFRateLimitError as e:
            # Rate limiting - stop trying and fall back immediately
            last_error = "Yahoo Finance rate limited. Please wait before retrying."
            print(f"[yf-history] >> ✗ RATE LIMITED: {str(e)}")
            print(f"[yf-history] >> Stopping attempts and using fallback")
            break  # Break out of loop - no point trying other intervals
        except Exception as e:
            last_error = str(e)
            print(f"[yf-history] >> ✗ Exception: {last_error}")
            continue

    # All intervals failed - return fallback data
    print(f"[yf-history] >> All intervals failed. Last error: {last_error}")
    print(f"[yf-history] >> Generating fallback data...")
    fallback_data = _generate_fallback_history(symbol)
    
    # Check if it's a rate limiting issue
    is_rate_limited = "rate" in last_error.lower() if last_error else False
    fallback_message = (
        "Yahoo Finance is rate limited. Please wait 15-30 minutes and try again."
        if is_rate_limited
        else f"Market data unavailable: {last_error}"
    )
    
    result = {
        "status": "fallback",
        "data": fallback_data,
        "symbol": symbol,
        "period": period,
        "interval_used": None,
        "message": fallback_message
    }
    print(f"[yf-history] ===== FALLBACK (data: {len(fallback_data)} points) =====")
    return result


@app.get("/yf-candles/{ticker}")
async def get_yf_candles(ticker: str, period: str = "1mo"):
    """
    Fetch OHLC candlestick data from yfinance.
    
    Args:
        ticker: Stock symbol (e.g., AAPL)
        period: Time period (1d, 5d, 1mo, 3mo, 6mo, 1y, 2y, 5y, 10y, ytd, max)
    
    Returns:
        {
            "status": "success" | "fallback" | "error",
            "data": [...],
            "message": "...",
            "symbol": "...",
            "period": "...",
            "interval_used": "..."
        }
    """
    symbol = ticker.upper().strip()
    period = period.lower().strip()
    
    # Validate period
    valid_periods = ["1d", "5d", "1mo", "3mo", "6mo", "1y", "2y", "5y", "10y", "ytd", "max"]
    if period not in valid_periods:
        period = "1mo"
    
    # Check cache first
    cached_response = _get_cached_candles(symbol, period)
    if cached_response:
        return cached_response
    
    # Get intervals to try
    intervals_to_try = _get_intervals_for_period(period)
    
    print(f"[yf-candles] ===== START =====")
    print(f"[yf-candles] Fetching {symbol} period={period}")
    print(f"[yf-candles] Trying intervals: {intervals_to_try}")

    last_error = None
    for selected_interval in intervals_to_try:
        try:
            print(f"[yf-candles] >> Attempting {symbol} period={period} interval={selected_interval}")
            
            data = await asyncio.to_thread(
                lambda selected_int=selected_interval: yf.Ticker(symbol).history(
                    period=period,
                    interval=selected_int,
                    actions=False,
                )
            )
            
            print(f"[yf-candles] >> Got response: type={type(data)}, empty={data.empty if hasattr(data, 'empty') else 'N/A'}")
            
            if data is None or data.empty:
                last_error = "No data returned from yfinance"
                print(f"[yf-candles] >> ✗ No data for {selected_interval}")
                continue

            # Check for required columns
            required_cols = ["Open", "High", "Low", "Close"]
            if not all(col in data.columns for col in required_cols):
                last_error = "Missing OHLC columns"
                print(f"[yf-candles] >> ✗ Missing columns. Have: {list(data.columns)}")
                continue

            print(f"[yf-candles] >> Processing {len(data)} rows...")
            response = []
            for timestamp, row in data.iterrows():
                try:
                    open_price = float(row.get("Open", 0))
                    high_price = float(row.get("High", 0))
                    low_price = float(row.get("Low", 0))
                    close_price = float(row.get("Close", 0))
                    
                    # Validate prices are finite numbers
                    if not all(isinstance(p, (int, float)) and not (p != p) for p in [open_price, high_price, low_price, close_price]):
                        continue
                    
                    if hasattr(timestamp, "to_pydatetime"):
                        iso_time = timestamp.to_pydatetime().isoformat()
                    else:
                        iso_time = str(timestamp)

                    response.append({
                        "time": iso_time,
                        "open": open_price,
                        "high": high_price,
                        "low": low_price,
                        "close": close_price,
                    })
                except (ValueError, TypeError):
                    continue

            # Ensure at least 2 data points
            if len(response) < 2:
                last_error = f"Insufficient data: {len(response)} candle(s)"
                print(f"[yf-candles] >> ✗ Too few candles: {len(response)}")
                continue

            print(f"[yf-candles] >> ✓ SUCCESS: {len(response)} candles")
            result = {
                "status": "success",
                "data": response,
                "symbol": symbol,
                "period": period,
                "interval_used": selected_interval,
                "message": f"Loaded {len(response)} candles"
            }
            print(f"[yf-candles] ===== SUCCESS =====")
            _cache_candles(symbol, period, result)  # Cache the successful response
            return result

        except YFRateLimitError as e:
            # Rate limiting - stop trying and fall back immediately
            last_error = "Yahoo Finance rate limited. Please wait before retrying."
            print(f"[yf-candles] >> ✗ RATE LIMITED: {str(e)}")
            print(f"[yf-candles] >> Stopping attempts and using fallback")
            break  # Break out of loop - no point trying other intervals
        except Exception as e:
            last_error = str(e)
            print(f"[yf-candles] >> ✗ Exception: {last_error}")
            continue

    # All intervals failed - return fallback data
    print(f"[yf-candles] >> All intervals failed. Last error: {last_error}")
    print(f"[yf-candles] >> Generating fallback data...")
    fallback_data = _generate_fallback_candles(symbol)
    
    # Check if it's a rate limiting issue
    is_rate_limited = "rate" in last_error.lower() if last_error else False
    fallback_message = (
        "Yahoo Finance is rate limited. Please wait 15-30 minutes and try again."
        if is_rate_limited
        else f"Market data unavailable: {last_error}"
    )
    
    result = {
        "status": "fallback",
        "data": fallback_data,
        "symbol": symbol,
        "period": period,
        "interval_used": None,
        "message": fallback_message
    }
    print(f"[yf-candles] ===== FALLBACK (data: {len(fallback_data)} candles) =====")
    return result


@app.get("/")
async def root():
    return {
        "status": "running",
        "clients": len(clients),
        "prices": prices,
        "finnhub_connected": bool(FINNHUB_API_KEY)
    }


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8001, log_level="info")