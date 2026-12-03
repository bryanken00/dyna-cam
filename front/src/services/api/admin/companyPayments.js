import { createAxiosInstanceWithInterceptor, userTypeAuth } from "../axios";

const api = createAxiosInstanceWithInterceptor("data", userTypeAuth.admin);

// PLAN-008 phase C: the company's own online-payment account. The keys are write-only —
// replies only say { provider, source, connected, mode, webhookUrl, sandbox, openCheckouts,
// tlpe, billeroo }. PLAN-012: the provider is Xendit or TLPE (with Billeroo posting).

// { payment }
export const getCompanyPaymentsApi = async () => {
  const response = await api.get("/api/v1/admin/company-payments");
  return response.data;
};

// Xendit { provider: "xendit", secretKey, callbackToken }, or TLPE { provider: "tlpe",
// authorization, secret, mode, billing, billerooToken?, billerooSku?, billerooServiceFee? } → { payment }
export const saveCompanyPaymentsApi = async (data) => {
  const response = await api.put("/api/v1/admin/company-payments", data);
  return response.data;
};

// → { payment }
export const disconnectCompanyPaymentsApi = async () => {
  const response = await api.delete("/api/v1/admin/company-payments");
  return response.data;
};

// PLAN-012: failed Billeroo posts back in the queue → { queued, payment }
export const retryBillerooPostsApi = async () => {
  const response = await api.post("/api/v1/admin/company-payments/billeroo/retry");
  return response.data;
};
