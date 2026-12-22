import { thresholds } from "@tgwrapped/contracts";
import { render } from "preact";
import "./styles.css";

function App() {
  return (
    <main class="shell">
      <h1>Telegram Wrapped 2026</h1>
      <p>Загрузите result.json — итоги года появятся здесь.</p>
      <p class="meta">
        {thresholds.deck.segments} сегментов по {thresholds.deck.segmentSeconds}{" "}
        секунд
      </p>
    </main>
  );
}

const root = document.getElementById("app");
if (root) {
  render(<App />, root);
}
