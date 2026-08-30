// =============================================================================
//  Robokassa: подписи и URL платёжной формы.
//  Документация: https://docs.robokassa.ru/
// =============================================================================
const crypto = require("crypto");
const config = require("./config");

const PAYMENT_BASE = "https://auth.robokassa.ru/Merchant/Index.aspx";

function md5(str) {
  return crypto.createHash("md5").update(str, "utf8").digest("hex");
}

/** Shp_* параметры в подписи — сортировка по имени ключа (без префикса Shp_). */
function shpSuffix(shp) {
  if (!shp || !Object.keys(shp).length) return "";
  return Object.keys(shp)
    .sort()
    .map((k) => `:Shp_${k}=${shp[k]}`)
    .join("");
}

function formatSum(amountRub) {
  return Number(amountRub).toFixed(2);
}

function paymentSignature({ outSum, invId, receiptEncoded, shp }) {
  const login = config.robokassa.merchantLogin;
  const p1 = config.robokassa.password1;
  const sum = formatSum(outSum);
  let base = `${login}:${sum}:${invId}`;
  if (receiptEncoded) base += `:${receiptEncoded}`;
  base += `:${p1}`;
  base += shpSuffix(shp);
  return md5(base);
}

function resultSignature({ outSum, invId, shp }) {
  const p2 = config.robokassa.password2;
  let base = `${outSum}:${invId}:${p2}`;
  base += shpSuffix(shp);
  return md5(base);
}

function buildReceiptItem({ name, sum, paymentObject = "service" }) {
  return {
    name: String(name).slice(0, 128),
    quantity: 1,
    sum: Number(sum),
    payment_method: "full_payment",
    payment_object: paymentObject,
    tax: "none",
  };
}

function encodeReceipt(receipt) {
  return encodeURIComponent(JSON.stringify(receipt));
}

function buildPaymentUrl({ outSum, invId, description, shp, recurring, receiptItems, successUrl, failUrl, resultUrl }) {
  const receipt =
    receiptItems && receiptItems.length
      ? {
          sno: config.robokassa.sno,
          items: receiptItems,
        }
      : null;
  const receiptEncoded = receipt ? encodeReceipt(receipt) : null;
  const signature = paymentSignature({ outSum, invId, receiptEncoded, shp });

  const params = new URLSearchParams({
    MerchantLogin: config.robokassa.merchantLogin,
    OutSum: formatSum(outSum),
    InvId: String(invId),
    Description: description.slice(0, 100),
    SignatureValue: signature,
  });
  if (config.robokassa.testMode) params.set("IsTest", "1");
  if (recurring) params.set("Recurring", "true");
  if (receiptEncoded) params.set("Receipt", receiptEncoded);
  if (resultUrl) params.set("ResultURL", resultUrl);
  if (successUrl) params.set("SuccessURL", successUrl);
  if (failUrl) params.set("FailURL", failUrl);

  for (const [k, v] of Object.entries(shp || {})) {
    params.set(`Shp_${k}`, String(v));
  }

  return `${PAYMENT_BASE}?${params.toString()}`;
}

module.exports = {
  md5,
  paymentSignature,
  resultSignature,
  buildPaymentUrl,
  buildReceiptItem,
  formatSum,
};
