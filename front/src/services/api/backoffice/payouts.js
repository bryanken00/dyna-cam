import { createAxiosInstanceWithInterceptor, userTypeAuth } from "../axios";

/**
 * PLAN-015 phase B: payouts to companies — /api/v1/backoffice/payouts. What DGSports owes
 * each company each month for the online payments it collected, and the transfers sent.
 */
const backofficeApi = () => createAxiosInstanceWithInterceptor("data", userTypeAuth.backoffice);
const BASE = "/api/v1/backoffice/payouts";

// { month?, companyId?, status?, page, pageSize } → { statements, totals, latestMonth, pagination }
export const getPayoutsApi = async (params) => {
  const response = await backofficeApi().get(BASE, { params });
  return response.data;
};

// → { statement: { …, payouts, lines, lateArrivals, canPay, canRecalculate } }
export const getPayoutApi = async (payoutStatementId) => {
  const response = await backofficeApi().get(`${BASE}/${payoutStatementId}`);
  return response.data;
};

// The statement's lines as CSV (the raw response: data is a Blob)
export const downloadPayoutLinesApi = async (payoutStatementId) =>
  backofficeApi().get(`${BASE}/${payoutStatementId}/lines.csv`, { responseType: "blob" });

// { month? } → { month, made: [{ companyId, payoutStatementId, statementCode }] }
export const makePayoutsApi = async (payload = {}) => {
  const response = await backofficeApi().post(`${BASE}/make`, payload);
  return response.data;
};

// Paid: { payoutStatementId, data: { amount, paidOn, method, reference?, note? } } → { payoutPaymentId, statement }
export const recordPayoutApi = async ({ payoutStatementId, data }) => {
  const response = await backofficeApi().post(`${BASE}/${payoutStatementId}/payments`, data);
  return response.data;
};

// { payoutStatementId, payoutPaymentId, reason } → { statement }
export const removePayoutApi = async ({ payoutStatementId, payoutPaymentId, reason }) => {
  const response = await backofficeApi().delete(`${BASE}/${payoutStatementId}/payments/${payoutPaymentId}`, {
    data: { reason },
  });
  return response.data;
};

// → { statement }
export const recalculatePayoutApi = async (payoutStatementId) => {
  const response = await backofficeApi().post(`${BASE}/${payoutStatementId}/recalculate`);
  return response.data;
};
