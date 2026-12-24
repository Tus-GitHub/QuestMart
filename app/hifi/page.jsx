import Hall from "./Hall";
import "./hall.css";

export const metadata = {
  title: "Hi-Fi world",
  description: "Walk around QuestMart: every game on one great wall, a player market, and a place to sell your own copies.",
};
export const viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#03060b" };

export default function HifiPage() {
  return <Hall />;
}
