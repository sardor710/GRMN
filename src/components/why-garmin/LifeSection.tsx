import { useTranslations } from "next-intl";
import { LearnMore } from "./LearnMore";
import { ScrollVideo } from "./ScrollVideo";
import { ContentSlider } from "./ContentSlider";
import { Disclaimer } from "./Disclaimer";

const B = "/minisite/why-garmin";

/** #life — Lifestyle Convenience feature grid. */
export function LifeSection() {
  const t = useTranslations("WhyGarmin");
  return (
    <section id="life">
      <div className="wrapper">
        {/* garmin-pay (full-width) */}
        <div id="garmin-pay" className="flex-box box full-box row-reverse dark scroll-play">
          <div className="video-con">
            <ScrollVideo id="video-garmin-pay" className="side" src={`${B}/video/life-garmin-pay.mp4`} />
          </div>
          <div className="text-con">
            <h2>{t("sections.garminPay.title")}</h2>
            <LearnMore
              name="Leave Your Credit Cards Home, Garmin Got You Covered"
              title={t("sections.garminPay.title")}
              body={t("sections.garminPay.body")}
              note={t("learnMore.certainWatches")}
              disclaimer={<Disclaimer kind="see-more" />}
            />
          </div>
        </div>

        <div className="container">
          <div className="flex-box">
            {/* music */}
            <div id="music" className="flex-box box scroll-play">
              <div className="video-con">
                <ScrollVideo id="video-music" className="watch side" src={`${B}/video/life-music.mp4`} />
              </div>
              <div className="text-con">
                <h3>{t("sections.music.title")}</h3>
                <LearnMore
                  name="Enjoy Music Without Your Phone"
                  title={t("sections.music.title")}
                  body={t("sections.music.body")}
                  note={t("learnMore.certainWatches")}
                  disclaimer={<Disclaimer kind="see-more" />}
                />
              </div>
            </div>

            {/* smart-notifications */}
            <div id="smart-notifications" className="flex-box box dark">
              <div className="flex-box column">
                <ContentSlider
                  slides={[
                    { content: <img className="screen" src={`${B}/images/life-smart-notifications.png`} alt="" /> },
                    {
                      isVideo: true,
                      content: (
                        <div className="video-con">
                          <video id="video-smart-notifications" className="screen" playsInline muted>
                            <source src={`${B}/video/life-smart-notifications.mp4`} type="video/mp4" />
                          </video>
                        </div>
                      ),
                    },
                  ]}
                />
                <h3>{t("sections.notifications.title")}</h3>
                <LearnMore
                  name="Never Miss Any Important Information"
                  title={t("sections.notifications.title")}
                  body={t("sections.notifications.body")}
                />
              </div>
            </div>
          </div>

          {/* clock */}
          <div id="clock" className="flex-box box row-reverse dark">
            <div
              className="bg-image"
              style={{ backgroundImage: `url('${B}/images/bg-clock.jpg')`, backgroundPosition: "left" }}
            />
            <div className="text-con">
              <h3>{t("sections.clock.title")}</h3>
              <LearnMore
                name="Bedfellow-Friendly Alarm"
                title={t("sections.clock.title")}
                body={t("sections.clock.body")}
              />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
