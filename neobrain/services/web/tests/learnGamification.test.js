// Unit-тесты геймификации NeoBrain Learn.
const { calcStreak, xpForStreak, levelFromXp, todayKey, yesterdayKey } = require("../src/learnGamification");

describe("learnGamification", () => {
  test("calcStreak — первый день", () => {
    expect(calcStreak(0, null)).toBe(1);
  });

  test("calcStreak — продолжение серии", () => {
    expect(calcStreak(3, yesterdayKey())).toBe(4);
  });

  test("calcStreak — тот же день", () => {
    expect(calcStreak(5, todayKey())).toBe(5);
  });

  test("calcStreak — серия сброшена", () => {
    expect(calcStreak(10, "2000-01-01")).toBe(1);
  });

  test("xpForStreak с бонусом", () => {
    expect(xpForStreak(1)).toBe(11);
    expect(xpForStreak(10)).toBe(17); // 10 + min(10,7)
  });

  test("levelFromXp", () => {
    expect(levelFromXp(0)).toBe(1);
    expect(levelFromXp(50)).toBe(2);
    expect(levelFromXp(120)).toBe(3);
  });
});
