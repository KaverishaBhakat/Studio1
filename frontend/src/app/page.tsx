import Navbar from "@/components/Navbar";
import Hero from "@/components/Hero";
import About from "@/components/About";
import FeatureCards from "@/components/FeatureCards";
import NoxisLandingSections from "@/components/landing/NoxisLandingSections";

export default function Home() {
  return (
    <>
      <Navbar />
      <main>
        <Hero />
        <section className="light">
          <About />
          <FeatureCards />
        </section>
        <NoxisLandingSections />
      </main>
    </>
  );
}
