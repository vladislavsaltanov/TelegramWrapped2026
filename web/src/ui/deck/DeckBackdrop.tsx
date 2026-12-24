/**
 * Статичный тёплый фон за колодой: плоское тёплое поле, едва заметная
 * подсветка сверху и зерно. Без анимации, звёзд и волн — декоративный
 * движущийся фон читается как ИИ-слоп и отвлекает от слайдов.
 * Стиль слоя — в styles.css (.deck-backdrop).
 */
export function DeckBackdrop() {
  return <div class="background-canvas deck-backdrop" aria-hidden="true" />;
}
