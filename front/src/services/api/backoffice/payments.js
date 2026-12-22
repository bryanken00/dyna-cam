import { createAxiosInstanceWithInterceptor, userTypeAuth } from "../axios";

/**
 * CR-066: DGSports' own online-payment account — /api/v1/backoffice/payments. Every
 * company's players pay into it. The keys are write-only — replies only say { provider,
 * source, connected, mode, webhookUrl, sandbox, openCheckouts, tlpe, billeroo }. PLAN-012:
 * the provider is Xendit or TLPE (with Billeroo posting).
 */
const backofficeApi = () => createAxiosInstanceWithInterceptor("data", userTypeAuth.backoffice);

// → { payment }
export const getPlatformPaymentsApi = async () => {
  const response = await backofficeApi().get("/api/v1/backoffice/payments");
  return response.data;
};

// Xendit { provider: "xendit", secretKey, callbackToken }, or TLPE { provider: "tlpe",
// authorization, secret, mode, billing, billerooToken?, billerooSku?, billerooServiceFee? } → { payment }
export const savePlatformPaymentsApi = async (data) => {
  const response = await backofficeApi().put("/api/v1/backoffice/payments", data);
  return response.data;
};

// → { payment }
export const disconnectPlatformPaymentsApi = async () => {
  const response = await backofficeApi().delete("/api/v1/backoffice/payments");
  return response.data;
};

// PLAN-012: failed Billeroo posts back in the queue → { queued, payment }
export const retryBillerooPostsApi = async () => {
  const response = await backofficeApi().post("/api/v1/backoffice/payments/billeroo/retry");
  return response.data;
};
