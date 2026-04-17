import api from './api';

// ============================================================================
// PORTFOLIO OPERATIONS
// ============================================================================

export async function getPortfolios() {
  const res = await api.get('portfolios/');
  return res.data;
}

export async function getPortfolioDetail(portfolioId) {
  const res = await api.get(`portfolios/${portfolioId}/`);
  return res.data;
}

export async function getPortfolioHoldings(portfolioId) {
  const res = await api.get(`portfolios/${portfolioId}/holdings/`);
  return res.data;
}

export async function getPortfolioGrowthHistory(portfolioId, days = 14) {
  const res = await api.get(`portfolios/${portfolioId}/growth-history/?days=${days}`);
  return res.data;
}

export async function createPortfolio(name) {
  const res = await api.post('portfolios/', { name });
  return res.data;
}

// ============================================================================
// TRADING OPERATIONS
// ============================================================================

export async function buyStock(portfolioId, symbol, quantity, price) {
  const res = await api.post('trade/buy/', {
    portfolio_id: portfolioId,
    symbol,
    quantity: parseInt(quantity),
    price: parseFloat(price),
  });
  return res.data;
}

export async function sellStock(portfolioId, symbol, quantity, price) {
  const res = await api.post('trade/sell/', {
    portfolio_id: portfolioId,
    symbol,
    quantity: parseInt(quantity),
    price: parseFloat(price),
  });
  return res.data;
}

// ============================================================================
// WATCHLIST OPERATIONS
// ============================================================================

export async function getWatchlist() {
  const res = await api.get('watchlist/');
  return res.data;
}

export async function toggleWatchlist(symbol) {
  const res = await api.post('watchlist/toggle/', { symbol });
  return res.data;
}

// ============================================================================
// TICKER OPERATIONS
// ============================================================================

export async function getTickers() {
  const res = await api.get('tickers/');
  return res.data;
}

export async function getTickerDetail(symbol) {
  const res = await api.get(`tickers/${symbol}/`);
  return res.data;
}

// ============================================================================
// TRANSACTION OPERATIONS
// ============================================================================

export async function getTransactions() {
  const res = await api.get('transactions/');
  return res.data;
}

// ============================================================================
// STOP LOSS OPERATIONS
// ============================================================================

export async function createStopLoss(portfolioId, data) {
  const res = await api.post(`portfolios/${portfolioId}/stop-loss/`, data);
  return res.data;
}

export async function getStopLossOrders(portfolioId) {
  const res = await api.get(`portfolios/${portfolioId}/stop-loss/`);
  return res.data;
}

export async function getStopLossDetail(orderId) {
  const res = await api.get(`stop-loss/${orderId}/`);
  return res.data;
}

export async function cancelStopLoss(orderId) {
  const res = await api.delete(`stop-loss/${orderId}/`);
  return res.data;
}

export async function getStopLossLogs(orderId) {
  const res = await api.get(`stop-loss/${orderId}/logs/`);
  return res.data;
}

export async function triggerStopLossCheck() {
  const res = await api.post('admin/trigger-stop-loss-check/');
  return res.data;
}

// Stop Loss API Object (for backward compatibility)
export const stopLossAPI = {
  createStopLoss,
  getStopLossOrders,
  getStopLossDetail,
  cancelStopLoss,
  getStopLossLogs,
  triggerStopLossCheck,
};
