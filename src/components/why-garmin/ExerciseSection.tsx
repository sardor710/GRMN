import { useTranslations } from "next-intl";
import { LearnMore } from "./LearnMore";
import { ScrollVideo } from "./ScrollVideo";
import { ContentSlider } from "./ContentSlider";
import { Disclaimer } from "./Disclaimer";

const B = "/minisite/why-garmin";

/** #exercise — Get Into Sports feature grid. */
export function ExerciseSection() {
  const t = useTranslations("WhyGarmin");
  return (
    <section id="exercise">
      <div className="wrapper">
        {/* sports (full-width) */}
        <div id="sports" className="flex-box box full-box dark scroll-play">
          <div className="video-con">
            <ScrollVideo id="video-sports" src={`${B}/video/exercise-sports.mp4`} />
          </div>
          <div className="text-con">
            <h2>{t("sections.sports.title")}</h2>
            <LearnMore
              name="No Matter How You Move, Garmin Moves with You"
              title={t("sections.sports.title")}
              body={t("sections.sports.body")}
            />
          </div>
        </div>

        <div className="container">
          {/* daily-workout */}
          <div id="daily-workout" className="flex-box box row-reverse dark">
            <ContentSlider
              slides={[
                {
                  isVideo: true,
                  content: (
                    <div className="video-con">
                      <video id="video-suggestion" className="screen" playsInline muted>
                        <source src={`${B}/video/exercise-suggestion.mp4`} type="video/mp4" />
                      </video>
                    </div>
                  ),
                },
                { content: <img className="screen" src={`${B}/images/screen-coach.png`} alt="" /> },
                { content: <img className="screen" src={`${B}/images/screen-recovery.png`} alt="" /> },
              ]}
            />
            <div className="text-con">
              <h3>{t("sections.dailyWorkout.title")}</h3>
              <LearnMore
                name="Move and Rest, Let Garmin Plan for You"
                title={t("sections.dailyWorkout.title")}
                body={t("sections.dailyWorkout.body")}
                note={t("learnMore.certainWatches")}
                disclaimer={<Disclaimer kind="see-more" />}
              />
            </div>
          </div>

          <div className="flex-box">
            {/* training */}
            <div id="training" className="flex-box box">
              <div className="flex-box column">
                <ContentSlider
                  slides={[
                    { content: <img className="screen" src={`${B}/images/screen-training-status.png`} alt="" /> },
                    { content: <img className="screen" src={`${B}/images/screen-training-effect.png`} alt="" /> },
                  ]}
                />
                <h3>{t("sections.training.title")}</h3>
                <LearnMore
                  name="Grasp Your Training Effectiveness"
                  title={t("sections.training.title")}
                  body={t("sections.training.body")}
                  note={t("learnMore.certainWatches")}
                  disclaimer={<Disclaimer kind="see-more" />}
                />
              </div>
            </div>

            {/* gps */}
            <div id="gps" className="flex-box box dark scroll-play">
              <div className="flex-box column">
                <div className="video-con">
                  <ScrollVideo id="video-gps" src={`${B}/video/exercise-gps.mp4`} />
                </div>
                <h3>{t("sections.gps.title")}</h3>
                <LearnMore
                  name="Flex Your Activity Tracks"
                  title={t("sections.gps.title")}
                  body={t("sections.gps.body")}
                />
              </div>
            </div>
          </div>

          <div className="flex-box">
            {/* battery */}
            <div id="battery" className="flex-box box dark scroll-play">
              <div className="bg-image" style={{ backgroundImage: `url('${B}/images/bg-solar.jpg')` }} />
              <div className="battery-video-con">
                <div className="video-con">
                  <img className="watch" src={`${B}/images/exercise-battery.png`} alt="" />
                  <ScrollVideo id="video-battery" src={`${B}/video/exercise-battery.mp4`} />
                </div>
              </div>
              <div className="text-con">
                <h3>{t("sections.battery.title")}</h3>
                <LearnMore
                  name="No More Running Out of Battery"
                  title={t("sections.battery.title")}
                  body={t("sections.battery.body")}
                  note={t("learnMore.certainWatches")}
                  disclaimer={<Disclaimer kind="find-watch" />}
                />
              </div>
            </div>

            {/* waterproof */}
            <div id="waterproof" className="flex-box box dark">
              <div
                className="bg-image"
                style={{ backgroundImage: `url('${B}/images/exercise-waterproof.jpg')` }}
              />
              <div className="text-con">
                <h3>{t("sections.waterproof.title")}</h3>
                <LearnMore
                  name="Works Perfectly Under Water"
                  title={t("sections.waterproof.title")}
                  body={t("sections.waterproof.body")}
                />
              </div>
            </div>
          </div>

          {/* flashlight */}
          <div id="flashlight" className="flex-box box row-reverse dark scroll-play">
            <div className="video-con">
              <ScrollVideo id="video-flashlight" src={`${B}/video/exercise-flashlight.mp4`} />
            </div>
            <div className="text-con">
              <h3>{t("sections.flashlight.title")}</h3>
              <LearnMore
                name="Move in the Dark"
                title={t("sections.flashlight.title")}
                body={t("sections.flashlight.body")}
                note={t("learnMore.certainWatches")}
                disclaimer={<Disclaimer kind="find-watch" />}
              />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
