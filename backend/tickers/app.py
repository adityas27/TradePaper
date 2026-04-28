import asyncio
import json
import os
from datetime import datetime, timedelta
from fastapi import FastAPI, WebSocket
from fastapi.middleware.cors import CORSMiddleware
import websockets
import httpx
import pandas as pd
import time
from pathlib import Path

FINNHUB_API_KEY = os.getenv("FINNHUB_API_KEY", "d6un5i1r01qig5455rsgd6un5i1r01qig5455rt0")
TICKERS = ["AAPL", "GOOGL", "MSFT", "AMZN", "NVDA", "META", "TSLA", "JPM"]

# Path to CSV data files
DATA_DIR = Path(__file__).parent / "data"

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
    Map period to recommended intervals.
    Returns list of intervals to try in order.
    """
    period_lower = period.lower()
    
    # Period -> intervals mapping
    period_intervals_map = {
        "1d": ["1m", "5m", "1h"],           
        "5d": ["1d", "1h"],    
        "1mo": ["1d"],                 
        "3mo": ["1d"],                       
        "6mo": ["1d"],                       
        "1y": ["1d"],                        
        "2y": ["1d"],                        
        "5y": ["1d"],                        
        "10y": ["1d", "1wk"],                
        "ytd": ["1d"],                       
        "max": ["1d", "1wk"],                
    }
    
    return period_intervals_map.get(period_lower, ["1d", "1h", "5m"])


def _load_csv_data(symbol: str) -> pd.DataFrame:
    """Load CSV data for a given symbol from local storage"""
    csv_path = DATA_DIR / f"{symbol.upper()}.csv"
    
    if not csv_path.exists():
        print(f"[csv-loader] ✗ CSV file not found: {csv_path}")
        return pd.DataFrame()
    
    try:
        # Read CSV with first row as header, skip rows 2 and 3 (ticker and empty date rows)
        df = pd.read_csv(csv_path, skiprows=[1, 2])
        
        # Rename the first column to 'Date' if it's not already named
        df = df.rename(columns={df.columns[0]: 'Date'})
        
        # Ensure we have the required columns (rename as needed)
        df.columns = ['Date', 'Close', 'High', 'Low', 'Open', 'Volume']
        
        # Convert Date column to datetime
        df['Date'] = pd.to_datetime(df['Date'])
        
        # Sort by date
        df = df.sort_values('Date')
        
        print(f"[csv-loader] ✓ Loaded {len(df)} rows from {symbol}.csv")
        return df
    except Exception as e:
        print(f"[csv-loader] ✗ Error loading CSV for {symbol}: {e}")
        return pd.DataFrame()


def _resample_data(df: pd.DataFrame, period: str) -> pd.DataFrame:
    """Resample daily data to match the requested period"""
    if df.empty:
        return df
    
    df = df.set_index('Date')
    
    # Resample based on period
    period_lower = period.lower()
    if period_lower in ['1d', '5d', '1mo', '3mo', '6mo', '1y', '2y', '5y']:
        # For these periods, we can use the daily data as-is or aggregate
        if period_lower == '1d':
            # For 1 day period, just return the most recent 1 day of data
            return df.tail(1).reset_index()
        else:
            # For other periods, return all available data (daily)
            return df.reset_index()
    elif period_lower in ['10y', 'max']:
        # For 10y and max, return weekly aggregates
        agg_dict = {
            'Close': 'last',
            'High': 'max',
            'Low': 'min',
            'Open': 'first',
            'Volume': 'sum'
        }
        df_resampled = df.resample('W').agg(agg_dict)
        return df_resampled.reset_index()
    else:
        # Default: return daily data
        return df.reset_index()


@app.get("/yf-history/{ticker}")
async def get_yf_history(ticker: str, period: str = "1mo", interval: str = None):
    """
    Fetch historical price data from local CSV files.
    
    Args:
        ticker: Stock symbol (e.g., AAPL)
        period: Time period (1d, 5d, 1mo, 3mo, 6mo, 1y, 2y, 5y, 10y, ytd, max)
        interval: Data interval (not used with CSV, kept for API compatibility)
    
    Returns:
        {
            "status": "success" | "error",
            "data": [...],
            "message": "...",
            "symbol": "...",
            "period": "...",
            "interval_used": "1d"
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
    
    print(f"[csv-history] ===== START =====")
    print(f"[csv-history] Fetching {symbol} period={period} from CSV")

    try:
        # Load CSV data in thread to avoid blocking
        df = await asyncio.to_thread(_load_csv_data, symbol)
        
        if df.empty:
            print(f"[csv-history] >> ✗ No data found for {symbol}")
            return {
                "status": "error",
                "data": [],
                "symbol": symbol,
                "period": period,
                "interval_used": None,
                "message": f"No CSV data available for {symbol}"
            }
        
        # Resample/filter data based on period
        df = await asyncio.to_thread(_resample_data, df, period)
        
        if df.empty:
            print(f"[csv-history] >> ✗ No data after resampling for {symbol}")
            return {
                "status": "error",
                "data": [],
                "symbol": symbol,
                "period": period,
                "interval_used": None,
                "message": f"No data available for period {period}"
            }
        
        # Filter data by period
        today = pd.Timestamp(datetime.utcnow().date())
        period_days = {
            "1d": 1,
            "5d": 5,
            "1mo": 30,
            "3mo": 90,
            "6mo": 180,
            "1y": 365,
            "2y": 730,
            "5y": 1825,
            "10y": 3650,
            "ytd": 365,
            "max": 999999
        }
        
        days = period_days.get(period, 30)
        cutoff_date = today - pd.Timedelta(days=days)
        df = df[df['Date'] >= cutoff_date]
        
        if df.empty:
            print(f"[csv-history] >> ✗ No data in period range for {symbol}")
            return {
                "status": "error",
                "data": [],
                "symbol": symbol,
                "period": period,
                "interval_used": None,
                "message": f"No data available for period {period}"
            }
        
        # Format response
        response = []
        for _, row in df.iterrows():
            date = pd.Timestamp(row['Date'])
            response.append({
                "time": date.isoformat(),
                "price": float(row['Close']),
            })
        
        print(f"[csv-history] >> ✓ SUCCESS: {len(response)} points")
        result = {
            "status": "success",
            "data": response,
            "symbol": symbol,
            "period": period,
            "interval_used": "1d",
            "message": f"Loaded {len(response)} data points from CSV"
        }
        print(f"[csv-history] ===== SUCCESS =====")
        _cache_history(symbol, period, result)
        return result

    except Exception as e:
        print(f"[csv-history] >> ✗ Exception: {str(e)}")
        return {
            "status": "error",
            "data": [],
            "symbol": symbol,
            "period": period,
            "interval_used": None,
            "message": f"Error loading data: {str(e)}"
        }


@app.get("/yf-candles/{ticker}")
async def get_yf_candles(ticker: str, period: str = "1mo"):
    """
    Fetch OHLC candlestick data from local CSV files.
    
    Args:
        ticker: Stock symbol (e.g., AAPL)
        period: Time period (1d, 5d, 1mo, 3mo, 6mo, 1y, 2y, 5y, 10y, ytd, max)
    
    Returns:
        {
            "status": "success" | "error",
            "data": [...],
            "message": "...",
            "symbol": "...",
            "period": "...",
            "interval_used": "1d"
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
    
    print(f"[csv-candles] ===== START =====")
    print(f"[csv-candles] Fetching {symbol} period={period} from CSV")

    try:
        # Load CSV data in thread to avoid blocking
        df = await asyncio.to_thread(_load_csv_data, symbol)
        
        if df.empty:
            print(f"[csv-candles] >> ✗ No data found for {symbol}")
            return {
                "status": "error",
                "data": [],
                "symbol": symbol,
                "period": period,
                "interval_used": None,
                "message": f"No CSV data available for {symbol}"
            }
        
        # Check for required columns
        required_cols = ["Open", "High", "Low", "Close"]
        if not all(col in df.columns for col in required_cols):
            print(f"[csv-candles] >> ✗ Missing columns. Have: {list(df.columns)}")
            return {
                "status": "error",
                "data": [],
                "symbol": symbol,
                "period": period,
                "interval_used": None,
                "message": "Missing OHLC columns in CSV"
            }
        
        # Filter data by period
        today = pd.Timestamp(datetime.utcnow().date())
        period_days = {
            "1d": 1,
            "5d": 5,
            "1mo": 30,
            "3mo": 90,
            "6mo": 180,
            "1y": 365,
            "2y": 730,
            "5y": 1825,
            "10y": 3650,
            "ytd": 365,
            "max": 999999
        }
        
        days = period_days.get(period, 30)
        cutoff_date = today - pd.Timedelta(days=days)
        df = df[df['Date'] >= cutoff_date]
        
        if df.empty:
            print(f"[csv-candles] >> ✗ No data in period range for {symbol}")
            return {
                "status": "error",
                "data": [],
                "symbol": symbol,
                "period": period,
                "interval_used": None,
                "message": f"No data available for period {period}"
            }
        
        print(f"[csv-candles] >> Processing {len(df)} rows...")
        response = []
        for _, row in df.iterrows():
            try:
                open_price = float(row.get("Open", 0))
                high_price = float(row.get("High", 0))
                low_price = float(row.get("Low", 0))
                close_price = float(row.get("Close", 0))
                
                # Validate prices are finite numbers
                if not all(isinstance(p, (int, float)) and not (p != p) for p in [open_price, high_price, low_price, close_price]):
                    continue
                
                date = pd.Timestamp(row['Date'])
                iso_time = date.isoformat()

                response.append({
                    "time": iso_time,
                    "open": open_price,
                    "high": high_price,
                    "low": low_price,
                    "close": close_price,
                })
            except (ValueError, TypeError):
                continue

        # Ensure at least 1 data point
        if len(response) < 1:
            print(f"[csv-candles] >> ✗ Too few candles: {len(response)}")
            return {
                "status": "error",
                "data": [],
                "symbol": symbol,
                "period": period,
                "interval_used": None,
                "message": f"No valid candles available"
            }

        print(f"[csv-candles] >> ✓ SUCCESS: {len(response)} candles")
        result = {
            "status": "success",
            "data": response,
            "symbol": symbol,
            "period": period,
            "interval_used": "1d",
            "message": f"Loaded {len(response)} candles from CSV"
        }
        print(f"[csv-candles] ===== SUCCESS =====")
        _cache_candles(symbol, period, result)
        return result

    except Exception as e:
        print(f"[csv-candles] >> ✗ Exception: {str(e)}")
        return {
            "status": "error",
            "data": [],
            "symbol": symbol,
            "period": period,
            "interval_used": None,
            "message": f"Error loading data: {str(e)}"
        }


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