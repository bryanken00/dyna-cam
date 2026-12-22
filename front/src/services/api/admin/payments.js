import { createAxiosInstanceWithInterceptor, userTypeAuth } from "../axios";

const api = createAxiosInstanceWithInterceptor("data", userTypeAuth.admin);

// { payments, totals: { today, thisMonth, countToday }, pagination }
export const getPaymentsApi = async (filters = {}) => {
  const response = await api.get("/api/v1/admin/payments", { params: filters });
  return response.data;
};

// CR-066: { onlinePayment: { on, provider, runBy } } — read-only; DGSports sets it up in the back office
export const getOnlinePaymentStatusApi = async () => {
  const response = await api.get("/api/v1/admin/online-payment");
  return response.data;
};

// { venues: [{ venueId, name, status }] } — the venue filter, under the payments permission
export const getPaymentOptionsApi = async () => {
  const response = await api.get("/api/v1/admin/payments/options");
  return response.data;
};

// The clip locks again
export const refundPaymentApi = async ({ paymentId, note }) => {
  const response = await api.post(
    `/api/v1/admin/payments/${paymentId}/refund`,
    note ? { note } : {},
  );
  return response.data;
};
