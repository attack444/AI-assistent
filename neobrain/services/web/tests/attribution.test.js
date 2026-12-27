// Юнит-тест атрибуции UTM → аккаунт (без БД/сети).
const { attributionFromRequest } = require("../src/utils/attribution");

describe("attribution", () => {
  test("читает валидную куку nb_utm", () => {
    const req = { cookies: { nb_utm: JSON.stringify({ utmSource: "vk", utmMedium: "cpc", utmCampaign: "spring", firstReferrer: "vk.com" }) } };
    expect(attributionFromRequest(req)).toEqual({
      utmSource: "vk", utmMedium: "cpc", utmCampaign: "spring", firstReferrer: "vk.com",
    });
  });

  test("обрезает слишком длинные значения и отбрасывает пустые", () => {
    const long = "x".repeat(300);
    const req = { cookies: { nb_utm: JSON.stringify({ utmSource: long, utmMedium: "", utmCampaign: "  " }) } };
    const out = attributionFromRequest(req);
    expect(out.utmSource.length).toBe(120);
    expect(out.utmMedium).toBeUndefined();
    expect(out.utmCampaign).toBeUndefined();
  });

  test("битая кука / нет куки → пустой объект", () => {
    expect(attributionFromRequest({ cookies: { nb_utm: "not-json" } })).toEqual({});
    expect(attributionFromRequest({ cookies: {} })).toEqual({});
    expect(attributionFromRequest({})).toEqual({});
  });
});
