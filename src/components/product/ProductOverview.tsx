"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import Image from "next/image";
import type { ProductDetail } from "@/types";

interface LifestyleBanner {
  id: string;
  imageDesktop: string;
  imageMobile: string;
}

// Text lives in messages/<locale>.json under ProductOverview.banners.<id>, .cards.<id>, .categories.<id>, .features.<id>.
const LIFESTYLE_BANNERS: LifestyleBanner[] = [
  { id: "limitless", imageDesktop: "/images/products/fenix8/66911-1-D.jpg", imageMobile: "/images/products/fenix8/66911-1-M.jpg" },
  { id: "evolved", imageDesktop: "/images/products/fenix8/66911-2-D.jpg", imageMobile: "/images/products/fenix8/66911-2-M.jpg" },
  { id: "beyond", imageDesktop: "/images/products/fenix8/66911-3-D.jpg", imageMobile: "/images/products/fenix8/66911-3-M.jpg" },
  { id: "pack", imageDesktop: "/images/products/fenix8/66911-4-D.jpg", imageMobile: "/images/products/fenix8/66911-4-M.jpg" },
  { id: "uncharted", imageDesktop: "/images/products/fenix8/66911-5-D.jpg", imageMobile: "/images/products/fenix8/66911-5-M.jpg" },
  { id: "adventuring", imageDesktop: "/images/products/fenix8/66911-6-D.jpg", imageMobile: "/images/products/fenix8/66911-6-M.jpg" },
];

const WHAT_YOU_LOVE_CARDS = [
  { id: "rugged", image: "/images/products/fenix8/66911-1.jpg" },
  { id: "speaker", image: "/images/products/fenix8/66911-2.jpg" },
  { id: "flashlight", image: "/images/products/fenix8/66911-3.jpg" },
  { id: "strength", image: "/images/products/fenix8/1228493-strength_stage.jpg" },
  { id: "knowledge", image: "/images/products/fenix8/66911-5.jpg" },
  { id: "routing", image: "/images/products/fenix8/66911-6.jpg" },
];

interface FeatureItem {
  id: string;
  icon?: string;
}

interface FeatureCategory {
  id: string;
  items: FeatureItem[];
}

const FEATURE_CATEGORIES: FeatureCategory[] = [
  {
    id: "performance",
    items: [
      { id: "enduranceScore", icon: "/images/products/fenix8/icons/ENDURANCE-SCORE.svg" },
      { id: "visualRacePredictor", icon: "/images/products/fenix8/icons/Race-Predictor.svg" },
      { id: "coursePlanner", icon: "/images/products/fenix8/icons/COURSE-PLANNER.svg" },
      { id: "paceproTechnology", icon: "/images/products/fenix8/icons/Dynamic_PacePro.svg" },
      { id: "climbproFeature", icon: "/images/products/fenix8/icons/Simulate_Inclines.svg" },
      { id: "gradeAdjustedPace", icon: "/images/products/fenix8/icons/GRADE-ADJUSTED-PACE.svg" },
      { id: "trainingReadiness", icon: "/images/products/fenix8/icons/TRAINING-READINESS.svg" },
      { id: "trainingStatus", icon: "/images/products/fenix8/icons/training-status.svg" },
      { id: "performanceMetrics", icon: "/images/products/fenix8/icons/Measure_Data.svg" },
      { id: "multisportAutoTransition", icon: "/images/products/fenix8/icons/LIFESTYLE.svg" },
      { id: "hillScore", icon: "/images/products/fenix8/icons/HILL-SCORE.svg" },
      { id: "dailySuggestedWorkouts", icon: "/images/products/fenix8/icons/Workout-Recommendations_Daily-Workout-Suggestions.svg" },
      { id: "recoveryTime", icon: "/images/products/fenix8/icons/recovery-time.svg" },
      { id: "raceWidget", icon: "/images/products/fenix8/icons/RACE-WIDGET.svg" },
      { id: "wristBasedRunningDynamics", icon: "/images/products/fenix8/icons/wrist-based-running-dynamics.svg" },
      { id: "garminCoach", icon: "/images/products/fenix8/icons/Garmin_Coach.svg" },
      { id: "runningEconomy", icon: "/images/products/fenix8/icons/RUNNING-ECONOMY.svg" },
      { id: "runningTolerance", icon: "/images/products/fenix8/icons/RUNNING-TOLERANCE.svg" },
      { id: "stepSpeedLoss", icon: "/images/products/fenix8/icons/STEP-SPEED-LOSS.svg" },
    ],
  },
  {
    id: "activities",
    items: [
      { id: "trackYourActivities", icon: "/images/products/fenix8/icons/track-fitness.svg" },
      { id: "recreationalDiving", icon: "/images/products/fenix8/icons/Multiple-Dive-Modes.svg" },
      { id: "hiitWorkouts", icon: "/images/products/fenix8/icons/HIIT-WORKOUTS.svg" },
      { id: "animatedWorkouts", icon: "/images/products/fenix8/icons/On-screen_workouts.svg" },
      { id: "backcountrySkiAndSnowboard", icon: "/images/products/fenix8/icons/ski.svg" },
      { id: "xcSkiPower", icon: "/images/products/fenix8/icons/XC-SKI-POWER.svg" },
      { id: "surfActivity", icon: "/images/products/fenix8/icons/surf.svg" },
      { id: "mtbDynamics", icon: "/images/products/fenix8/icons/MTB-DYNAMICS---MOUNTAIN-BIKE-DYNAMICS.svg" },
      { id: "ruckingActivity", icon: "/images/products/fenix8/icons/RUCKING-ACTIVITY.svg" },
      { id: "packWeight", icon: "/images/products/fenix8/icons/Weight-Trend.svg" },
    ],
  },
  {
    id: "navigation",
    items: [
      { id: "outdoorMaps+", icon: "/images/products/fenix8/icons/Outdoor-Maps.svg" },
      { id: "garminTrails", icon: "/images/products/fenix8/icons/NEXTFORK-MAP-GUIDE.svg" },
      { id: "satiqTechnology", icon: "/images/products/fenix8/icons/MultiBand.svg" },
      { id: "abcSensors", icon: "/images/products/fenix8/icons/COMPASS.svg" },
      { id: "multicontinentTopoMaps", icon: "/images/products/fenix8/icons/GLOBAL.svg" },
      { id: "nextforkMapGuide", icon: "/images/products/fenix8/icons/NEXTFORK-MAP-GUIDE.svg" },
      { id: "upAheadFeature", icon: "/images/products/fenix8/icons/UP-AHEAD.svg" },
      { id: "coursesWithTurnByTurnDirections", icon: "/images/products/fenix8/icons/CREATE-COURSES-AND-SEE-ROAD-SURFACE-TYPE.svg" },
      { id: "skiviewMaps", icon: "/images/products/fenix8/icons/SKIVIEW-MAPS.svg" },
      { id: "golfCourseMaps", icon: "/images/products/fenix8/icons/full-color-courseview-maps-tee-hero.svg" },
    ],
  },
  {
    id: "health",
    items: [
      { id: "morningReport", icon: "/images/products/fenix8/icons/MORNING-REPORT.svg" },
      { id: "eveningReport", icon: "/images/products/fenix8/icons/EVENING-REPORT.svg" },
      { id: "hrvStatus", icon: "/images/products/fenix8/icons/HRV-STATUS.svg" },
      { id: "wristBasedHeartRate", icon: "/images/products/fenix8/icons/WristHeartRate.svg" },
      { id: "garminEcgApp", icon: "/images/products/fenix8/icons/30-Second-Recording.svg" },
      { id: "pulseOxSensor", icon: "/images/products/fenix8/icons/Pulseox.svg" },
      { id: "sleepCoach", icon: "/images/products/fenix8/icons/SLEEP-COACH.svg" },
      { id: "breathingVariations", icon: "/images/products/fenix8/icons/BREATHING-VARIATIONS-THROUGHOUT-THE-NIGHT.svg" },
      { id: "lifestyleLogging", icon: "/images/products/fenix8/icons/Report.svg" },
      { id: "nutritionInTheGarminConnectApp", icon: "/images/products/fenix8/icons/NUTRITION-IN-GARMIN-CONNECT.svg" },
      { id: "napDetection", icon: "/images/products/fenix8/icons/Nap-Detection.svg" },
      { id: "jetLagAdviser", icon: "/images/products/fenix8/icons/jet-lag-advisor.svg" },
      { id: "healthStatus", icon: "/images/products/fenix8/icons/health-status.svg" },
      { id: "bodyBatteryEnergyMonitoring", icon: "/images/products/fenix8/icons/BodyBattery.svg" },
      { id: "stressTracking", icon: "/images/products/fenix8/icons/Health_And_Fitness_Tracking.svg" },
      { id: "healthSnapshotFeature", icon: "/images/products/fenix8/icons/health-snapshot.svg" },
      { id: "respirationTracking", icon: "/images/products/fenix8/icons/respiration.svg" },
      { id: "hydrationTracking", icon: "/images/products/fenix8/icons/hyrdation.svg" },
      { id: "altitudeAndHeatAcclimation", icon: "/images/products/fenix8/icons/HEAT-AND-ALTITUDE-ACCLIMATION.svg" },
      { id: "womensHealthTracking", icon: "/images/products/fenix8/icons/MCT.svg" },
      { id: "naturalCyclesCompatibility", icon: "/images/products/fenix8/icons/Natural-Cycle.svg" },
      { id: "smartWakeAlarm", icon: "/images/products/fenix8/icons/ON-DEVICE-BIKE-BELL.svg" },
      { id: "mobility", icon: "/images/products/fenix8/icons/MOVE-ALERTS.svg" },
    ],
  },
  {
    id: "connected",
    items: [
      { id: "garminConnectApp", icon: "/images/products/fenix8/icons/Garmin_Connect.svg" },
      { id: "garminMessengerApp", icon: "/images/products/fenix8/icons/GARMIN-MESSENGER-APP.svg" },
      { id: "smartNotifications", icon: "/images/products/fenix8/icons/Messaging.svg" },
      { id: "worksWithWhatsapp", icon: "/images/products/fenix8/icons/WhatsApp.svg" },
      { id: "music", icon: "/images/products/fenix8/icons/Music.svg" },
      { id: "garminPayContactlessPayments", icon: "/images/products/fenix8/icons/Garmin_Pay.svg" },
      { id: "garminShare", icon: "/images/products/fenix8/icons/Share.svg" },
      { id: "safetyAndTrackingFeatures", icon: "/images/products/fenix8/icons/assistance.svg" },
      { id: "stocksTracker", icon: "/images/products/fenix8/icons/stocks.svg" },
      { id: "sportsScores", icon: "/images/products/fenix8/icons/sports-score.svg" },
      { id: "connectIqStore", icon: "/images/products/fenix8/icons/CONNECT-IQ-STORE.svg" },
      { id: "powerManager", icon: "/images/products/fenix8/icons/power-manager.svg" },
    ],
  },
];

export function ProductOverview({ product: _product }: { product?: ProductDetail }) {
  const t = useTranslations("ProductOverview");
  const [videoOpen, setVideoOpen] = useState(false);

  return (
    <div className="w-full text-black">
      {/* 1. Full-Bleed Lifestyle Banners - 0px gap, uncropped, full width */}
      <section className="flex flex-col p-0 m-0">
        {LIFESTYLE_BANNERS.map((banner, index) => (
          <div
            key={banner.id}
            className="relative w-full aspect-[16/9] min-h-[300px] overflow-hidden bg-black text-white"
          >
            <Image
              src={banner.imageDesktop}
              alt={t(`banners.${banner.id}.title`)}
              fill
              priority={index === 0}
              sizes="100vw"
              className="object-cover object-center"
            />
            {/* Subtle Gradient Overlay */}
            <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-black/30" />

            <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center">
              <h2 className="g-heading text-[32px] tracking-tight text-white md:text-[54px] lg:text-[68px]">
                {t(`banners.${banner.id}.title`)}
              </h2>
              <div className="mt-4 inline-block bg-black/75 px-5 py-2 text-[12px] font-semibold uppercase tracking-[0.1em] text-white backdrop-blur-sm md:text-[14px]">
                {t(`banners.${banner.id}.tagline`)}
              </div>
            </div>
          </div>
        ))}

        {/* 2. Video Feature Banner - 0 gap */}
        <div className="relative w-full aspect-[16/9] min-h-[300px] overflow-hidden bg-neutral-900">
          <Image
            src="/images/products/fenix8/66911-VID-D.jpg"
            alt={t("videoAlt")}
            fill
            sizes="100vw"
            className="object-cover object-center"
          />
          <div className="absolute inset-0 bg-black/25" />
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
            <button
              type="button"
              onClick={() => setVideoOpen(true)}
              aria-label={t("playVideo")}
              className="flex flex-col items-center gap-3 cursor-pointer"
            >
              <div className="flex h-20 w-20 items-center justify-center rounded-full border-2 border-white bg-black/60 shadow-2xl transition-colors hover:bg-white hover:text-black group">
                <svg
                  className="h-8 w-8 translate-x-0.5 fill-white transition-colors group-hover:fill-black"
                  viewBox="0 0 24 24"
                >
                  <path d="M8 5v14l11-7z" />
                </svg>
              </div>
              <span className="text-[13px] font-bold uppercase tracking-[0.1em] text-white drop-shadow">
                {t("watchVideo")}
              </span>
            </button>
          </div>
        </div>

        {/* 3. Product Lineup Banner - 0 gap */}
        <div className="relative w-full aspect-[16/9] min-h-[260px] overflow-hidden bg-neutral-900">
          <Image
            src="/images/products/fenix8/66911-FAN-D.jpg"
            alt={t("lineupAlt")}
            fill
            sizes="100vw"
            className="object-cover object-center"
          />
        </div>
      </section>

      {/* Video Modal */}
      {videoOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-4"
        >
          <div className="relative aspect-video w-full max-w-5xl overflow-hidden rounded-lg bg-black shadow-2xl">
            <button
              onClick={() => setVideoOpen(false)}
              className="absolute right-4 top-4 z-10 flex h-10 w-10 items-center justify-center rounded-full bg-black/80 text-2xl text-white hover:bg-black cursor-pointer"
              aria-label={t("closeVideo")}
            >
              ×
            </button>
            <iframe
              className="h-full w-full"
              src="https://www.youtube.com/embed/kYm0K5G2_5Q?autoplay=1&rel=0"
              title={t("videoTitle")}
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
            />
          </div>
        </div>
      )}

      {/* 4. Overview Intro Block */}
      <section className="mx-auto max-w-[900px] px-6 py-16 text-center">
        <h2 className="g-heading text-[32px] text-black md:text-[44px]">{t("introTitle")}</h2>
        <p className="mt-4 text-[17px] leading-relaxed text-neutral-700 md:text-[19px]">
          {t("introBody")}
        </p>
      </section>

      {/* 5. WHAT YOU'LL LOVE Section (6-Card Grid - Static, No Zoom Animations) */}
      <section className="bg-neutral-50 px-6 py-16">
        <div className="mx-auto max-w-[1280px]">
          <div className="mb-12 text-center">
            <h2 className="g-heading text-[28px] uppercase tracking-wide text-black md:text-[40px]">
              {t("loveTitle")}
            </h2>
          </div>

          <div className="grid grid-cols-1 gap-8 md:grid-cols-2 lg:grid-cols-3">
            {WHAT_YOU_LOVE_CARDS.map((card) => (
              <div
                key={card.id}
                className="flex flex-col overflow-hidden rounded-lg bg-white shadow-sm border border-neutral-200"
              >
                <div className="relative aspect-[4/3] w-full overflow-hidden bg-neutral-100">
                  <Image
                    src={card.image}
                    alt={t(`cards.${card.id}.title`)}
                    fill
                    sizes="(max-width: 768px) 100vw, (max-width: 1200px) 50vw, 33vw"
                    className="object-cover"
                  />
                </div>
                <div className="flex flex-1 flex-col p-6">
                  <h3 className="g-heading text-[20px] text-black md:text-[22px]">{t(`cards.${card.id}.title`)}</h3>
                  <p className="mt-3 text-[15px] leading-relaxed text-neutral-600">{t(`cards.${card.id}.body`)}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 6. UNLEASH A STRONGER YOU Categorized 5-Column Feature Grid with Vector Icons matching reference */}
      <section className="px-6 py-20 bg-white">
        <div className="mx-auto max-w-[1360px]">
          <div className="mb-16 text-center">
            <h2 className="g-heading text-[32px] uppercase tracking-wide text-black md:text-[46px]">
              {t("unleashTitle")}
            </h2>
            <p className="mt-2 text-[16px] text-neutral-600">
              {t("unleashLead")}
            </p>
          </div>

          <div className="space-y-24">
            {FEATURE_CATEGORIES.map((cat) => (
              <div key={cat.id} className="space-y-10">
                {/* Category Header with Divider Rule */}
                <div>
                  <h3 className="g-heading text-[28px] sm:text-[34px] md:text-[38px] lg:text-[42px] font-bold uppercase tracking-[0.02em] text-black leading-tight">
                    {t(`categories.${cat.id}`)}
                  </h3>
                  <div className="mt-4 mb-8 h-[1px] w-full bg-neutral-300" />
                </div>

                {/* 5-Column Grid on Desktop, 2-3 on Mobile/Tablet */}
                <div className="grid grid-cols-2 gap-x-6 gap-y-14 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
                  {cat.items.map((item) => (
                    <div
                      key={item.id}
                      className="flex flex-col items-center text-center"
                    >
                      {/* SVG Line Icon */}
                      {item.icon ? (
                        <div className="relative mb-3.5 flex h-16 w-16 items-center justify-center">
                          <Image
                            src={item.icon}
                            alt={t(`features.${item.id}.title`)}
                            width={56}
                            height={56}
                            className="h-14 w-14 object-contain"
                          />
                        </div>
                      ) : (
                        <div className="mb-3.5 h-16 w-16" />
                      )}

                      {/* Feature Title */}
                      <h4 className="g-heading text-[16px] sm:text-[17px] md:text-[18px] font-bold uppercase tracking-[0.03em] text-black leading-snug">
                        {t(`features.${item.id}.title`)}
                      </h4>

                      {/* Feature Description */}
                      <p className="mt-2.5 text-[14px] leading-relaxed text-neutral-600">
                        {t(`features.${item.id}.description`)}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 7. Disclaimers & Footnotes */}
      <section className="border-t border-neutral-200 bg-neutral-100 px-6 py-12 text-[13px] leading-relaxed text-neutral-600">
        <div className="mx-auto max-w-[1280px] space-y-2">
          {(["n1", "n2", "n3", "n4"] as const).map((note, index) => (
            <p key={note}>
              <sup>{index + 1}</sup> {t(`footnotes.${note}`)}
            </p>
          ))}
          <p>{t("trademarks")}</p>
        </div>
      </section>
    </div>
  );
}
