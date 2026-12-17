import { useTranslations } from "next-intl";
import { LearnMore } from "./LearnMore";
import { ScrollVideo } from "./ScrollVideo";
import { ContentSlider } from "./ContentSlider";

const B = "/minisite/why-garmin";

/** #health — Manage Health feature grid. */
export function HealthSection() {
  const t = useTranslations("WhyGarmin");
  return (
    <section id="health">
      <div className="wrapper">
        {/* news (full-width) */}
        <div id="news" className="flex-box box full-box row-reverse dark scroll-play">
          <div className="video-con">
            <ScrollVideo id="video-news" src={`${B}/video/health-news.mp4`} />
          </div>
          <div className="text-con">
            <h2>{t("sections.news.title")}</h2>
            <LearnMore
              name="Garmin watches helps you understand your body condition at all times"
              title={t("sections.news.title")}
              body={t("sections.news.body")}
              note={t("sections.news.note")}
            />
          </div>
        </div>

        <div className="container">
          <div className="flex-box">
            {/* sleep */}
            <div id="sleep" className="flex-box box scroll-play">
              <div className="video-con">
                <ScrollVideo id="video-sleep" className="watch side" src={`${B}/video/health-sleep.mp4`} />
              </div>
              <div className="text-con">
                <h3>{t("sections.sleep.title")}</h3>
                <LearnMore
                  name="Analyze Your Sleep to Make It Better"
                  title={t("sections.sleep.title")}
                  body={t("sections.sleep.body")}
                />
              </div>
            </div>

            {/* stress */}
            <div id="stress" className="flex-box box dark">
              <div className="flex-box column">
                <ContentSlider
                  slides={[
                    { content: <img className="screen" src={`${B}/images/screen-stress.png`} alt="" /> },
                    { content: <img className="screen" src={`${B}/images/screen-stress-b.png`} alt="" /> },
                  ]}
                />
                <h3>{t("sections.stress.title")}</h3>
                <LearnMore
                  name="Don't Let Your Stress Go Off the Chart"
                  title={t("sections.stress.title")}
                  body={t("sections.stress.body")}
                />
              </div>
            </div>
          </div>

          <div className="flex-box">
            {/* body-battery */}
            <div id="body-battery" className="flex-box box dark scroll-play">
              <div className="flex-box column">
                <div className="video-con">
                  <ScrollVideo id="video-body-battery" src={`${B}/video/health-body-battery.mp4`} />
                </div>
                <h3>{t("sections.bodyBattery.title")}</h3>
                <LearnMore
                  name="Avoid Getting Strained"
                  title={t("sections.bodyBattery.title")}
                  body={t("sections.bodyBattery.body")}
                />
              </div>
            </div>

            {/* hydration */}
            <div id="hydration" className="flex-box box row-reverse scroll-play">
              <div className="video-con">
                <ScrollVideo id="video-hydration" className="watch" src={`${B}/video/health-hydration.mp4`} />
              </div>
              <div className="text-con">
                <h3>{t("sections.hydration.title")}</h3>
                <LearnMore
                  name="Don't Forget to Stay Hydrated"
                  title={t("sections.hydration.title")}
                  body={t("sections.hydration.body")}
                />
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
