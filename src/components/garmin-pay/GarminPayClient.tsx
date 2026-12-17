"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";

export function GarminPayClient() {
  const t = useTranslations("GarminPay");
  const sup = { sup: (chunks: React.ReactNode) => <sup>{chunks}</sup> };
  const [isPlaying, setIsPlaying] = useState(false);

  return (
    <>
      {/* Hero Section */}
      <section
        className="hero"
        style={{ backgroundImage: "url('/minisite/garmin-pay/images/hero.jpg')" }}
        aria-label={t("heroLabel")}
      />

      {/* Intro Section */}
      <section id="intro">
        <div className="wrapper">
          <div className="container">
            <h1>{t("brandName")}</h1>
            <p>{t.rich("introText", sup)}</p>
            <a
              target="_blank"
              rel="noopener noreferrer"
              className="btn-black-border btn-size-default"
              href="https://www.garmin.com.sg/products/wearables/?cat=garmin-pay"
            >
              {t("learnMore")}
            </a>
            <br />
            <img src="/minisite/garmin-pay/images/garmin-pay.jpg" alt={t("brandName")} />
          </div>
        </div>
      </section>

      {/* Purchases Section */}
      <section className="purchases">
        <div className="wrapper">
          <div className="flex-box row-reverse">
            <div
              className="bg-image"
              style={{ backgroundImage: "url('/minisite/garmin-pay/images/purchases.jpg')" }}
            />
            <div className="text-con">
              <h2 className="app__purchases__copy__title">{t("purchasesTitle")}</h2>
              <p className="app__purchases__copy__text">{t("purchasesText")}</p>
            </div>
          </div>
        </div>
      </section>

      {/* Where It Works Section */}
      <section className="bank light-gray">
        <div className="wrapper">
          <div className="container">
            <img
              className="icon"
              src="/minisite/garmin-pay/images/icon-where-it-works.svg"
              alt={t("whereAlt")}
            />
            <h2>{t.rich("whereTitle", sup)}</h2>
            <p>{t("whereText")}</p>
            <a
              target="_blank"
              rel="noopener noreferrer"
              className="btn-black-border btn-size-default"
              href="https://www.garmin.com/en-SG/garminpay/banks/"
            >
              {t("learnMore")}
            </a>
          </div>
        </div>
      </section>

      {/* Transit Section */}
      <section className="transit light-gray">
        <div className="wrapper">
          <div className="container">
            <h2>{t("transitTitle")}</h2>
            <p>{t("transitText")}</p>
            <a
              target="_blank"
              rel="noopener noreferrer"
              className="btn-black-border btn-size-default"
              href="https://www.garmin.com/en-SG/garminpay/transit/"
            >
              {t("learnMore")}
            </a>
          </div>
        </div>
      </section>

      {/* Quick and Easy to Use Section */}
      <section className="quick-and-easy">
        <div className="wrapper">
          <div className="container">
            <div className="flex-box">
              <img src="/minisite/garmin-pay/images/quickAndEasy.jpg" alt={t("quickTitle")} />
              <div className="text-con">
                <h2>{t("quickTitle")}</h2>
                <p>{t("quickText")}</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Privacy and Security Section */}
      <section className="privacy light-gray">
        <div className="wrapper">
          <div className="container">
            <img
              className="icon"
              src="/minisite/garmin-pay/images/icon-privacy-and-security.svg"
              alt={t("privacyTitle")}
            />
            <h2>{t("privacyTitle")}</h2>
            <p>{t("privacyText")}</p>
          </div>
        </div>
      </section>

      {/* Video Section */}
      <section className="video">
        <div className="flex-box row-reverse">
          <div
            className="app__video__player"
            style={{
              backgroundImage: "url('/minisite/garmin-pay/images/maxresdefault.jpg')",
            }}
          >
            {!isPlaying ? (
              <button
                type="button"
                onClick={() => setIsPlaying(true)}
                className="app__video__player__play"
                aria-label={t("playVideo")}
                style={{ cursor: "pointer", background: "none", border: "none", padding: 0 }}
              >
                <span>{t("play")}</span>
                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
                  <circle
                    fill="rgba(0,0,0,.4)"
                    stroke="#FFF"
                    strokeWidth="2"
                    strokeMiterlimit="10"
                    cx="49.6"
                    cy="49.4"
                    r="44.4"
                  />
                  <path fill="#FFF" d="M52.4 44.8l9.7 5.6-9.7 5.6-9.8 5.6V39.2" />
                </svg>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setIsPlaying(false)}
                  className="app__video__player__stop"
                  aria-label={t("closeVideo")}
                  style={{ border: "none" }}
                >
                  ×
                </button>
                <iframe
                  className="app__video__player__iframe"
                  src="https://www.youtube.com/embed/8B2eJs3RhUE?autoplay=1&rel=0"
                  title={t("videoTitle")}
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                />
              </>
            )}
          </div>
          <div className="text-con">
            <h2>{t("creditTitle")}</h2>
            <p>{t.rich("creditText", sup)}</p>
          </div>
        </div>
      </section>

      {/* Tips for Retailers Section */}
      <section className="retailers-tips">
        <div className="wrapper">
          <div className="flex-box">
            <div
              className="bg-image"
              style={{
                backgroundImage: "url('/minisite/garmin-pay/images/tip-for-banks.jpg')",
                backgroundPosition: "right",
              }}
            />
            <div className="text-con">
              <h2>{t("retailersTitle")}</h2>
              <p className="question">{t("retailersQ1")}</p>
              <p>{t("retailersA1")}</p>
              <p>{t("retailersBanks")}</p>
              <p className="question">{t("retailersQ2")}</p>
              <p>{t("retailersA2")}</p>
            </div>
          </div>
        </div>
      </section>

      {/* Connect IQ Store Section */}
      <section id="connect-iq" className="connect-iq" style={{ backgroundColor: "#eee" }}>
        <div className="wrapper">
          <div className="container">
            <h2>{t("connectIqTitle")}</h2>
            <p>{t("connectIqText")}</p>
            <a
              target="_blank"
              rel="noopener noreferrer"
              className="btn-connect-iq btn-black-border btn-size-default"
              href="https://apps.garmin.com/"
              data-ga-title="Garmin Pay - Explore page,Link,Connect IQ Store,Learn More"
            >
              {t("connectIqStore")}
            </a>
          </div>
        </div>
      </section>

      {/* Disclaimers Section */}
      <section className="disclaimers">
        <div className="wrapper">
          <div className="container" style={{ textAlign: "left" }}>
            <p className="app__disclaimer">
              {t.rich("disclaimer1", {
                ...sup,
                link: (chunks) => (
                  <a href="https://www.garmin.com/en-US/garminpay/banks/" target="_blank" rel="noopener noreferrer">
                    {chunks}
                  </a>
                ),
              })}
            </p>
            <p className="app__disclaimer">{t("disclaimerVisa")}</p>
          </div>
        </div>
      </section>
    </>
  );
}
