// XP, streak и «продолжить урок» для NeoBrain Learn.
const prisma = require("./db");

const XP_PER_LESSON = 10;
const MAX_STREAK_BONUS = 7;

function todayKey() {
  return new Date().toISOString().slice(0, 10);
}

function yesterdayKey() {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return d.toISOString().slice(0, 10);
}

function calcStreak(currentStreak, lastActiveDay) {
  const today = todayKey();
  if (!lastActiveDay) return 1;
  if (lastActiveDay === today) return currentStreak;
  if (lastActiveDay === yesterdayKey()) return currentStreak + 1;
  return 1;
}

function xpForStreak(streak) {
  return XP_PER_LESSON + Math.min(streak, MAX_STREAK_BONUS);
}

function levelFromXp(xp) {
  return Math.floor(xp / 50) + 1;
}

async function getOrCreateProfile(userId) {
  return prisma.learnProfile.upsert({
    where: { userId },
    update: {},
    create: { userId },
  });
}

function continueUrl(profile) {
  if (!profile?.lastCourseSlug || !profile?.lastLessonSlug) return null;
  return `/neobrain/learn/${profile.lastCourseSlug}/${profile.lastLessonSlug}`;
}

function profilePayload(profile) {
  if (!profile) {
    return { xp: 0, streak: 0, level: 1, continueUrl: null };
  }
  return {
    xp: profile.xp,
    streak: profile.streak,
    level: levelFromXp(profile.xp),
    continueUrl: continueUrl(profile),
    lastCourseSlug: profile.lastCourseSlug,
    lastLessonSlug: profile.lastLessonSlug,
    lastLessonAt: profile.lastLessonAt,
  };
}

async function recordVisit(userId, courseSlug, lessonSlug) {
  const profile = await getOrCreateProfile(userId);
  const streak = calcStreak(profile.streak, profile.lastActiveDay);
  const updated = await prisma.learnProfile.update({
    where: { userId },
    data: {
      streak,
      lastActiveDay: todayKey(),
      lastCourseSlug: courseSlug,
      lastLessonSlug: lessonSlug,
      lastLessonAt: new Date(),
    },
  });
  return profilePayload(updated);
}

async function awardOnPass(userId, lessonId) {
  const existing = await prisma.lessonProgress.findUnique({
    where: { userId_lessonId: { userId, lessonId } },
  });
  if (existing?.passed) {
    const profile = await getOrCreateProfile(userId);
    return { xpEarned: 0, alreadyPassed: true, ...profilePayload(profile) };
  }

  const profile = await getOrCreateProfile(userId);
  const streak = calcStreak(profile.streak, profile.lastActiveDay);
  const xpEarned = xpForStreak(streak);

  await prisma.lessonProgress.upsert({
    where: { userId_lessonId: { userId, lessonId } },
    update: { passed: true, passedAt: new Date() },
    create: { userId, lessonId, passed: true, passedAt: new Date() },
  });

  const fresh = await prisma.learnProfile.update({
    where: { userId },
    data: {
      xp: { increment: xpEarned },
      streak,
      lastActiveDay: todayKey(),
    },
  });

  return {
    xpEarned,
    alreadyPassed: false,
    ...profilePayload(fresh),
  };
}

module.exports = {
  XP_PER_LESSON,
  MAX_STREAK_BONUS,
  todayKey,
  yesterdayKey,
  calcStreak,
  xpForStreak,
  levelFromXp,
  getOrCreateProfile,
  recordVisit,
  awardOnPass,
  profilePayload,
  continueUrl,
};
