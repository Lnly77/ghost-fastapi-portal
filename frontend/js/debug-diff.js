(() => {
  if (new URLSearchParams(window.location.search).get("debug") !== "1") {
    return;
  }

  document.documentElement.classList.add("debug-mode");

  const legend = document.createElement("aside");
  legend.className = "debug-legend";
  legend.setAttribute("aria-label", "Режим сравнения");

  const legendDot = document.createElement("span");
  legendDot.className = "debug-legend-dot";
  legendDot.setAttribute("aria-hidden", "true");

  const legendText = document.createElement("span");
  legendText.textContent = "Наведите на красную точку, чтобы увидеть изменение";

  legend.append(legendDot, legendText);
  document.body.append(legend);

  const changes = [
    [".site-header", "Шапка и навигация собраны в адаптивную строку."],
    [".hero", "Добавлен вводный блок с описанием и выбором группы."],
    ["#plan", "Расписание перестроено в адаптивную сетку карточек."],
    ["#aktualnosci", "Список новостей заменён карточками."],
    ["#zglos", "Изменена компоновка формы; описание ошибки занимает всю ширину."],
    [".site-footer", "Содержимое подвала выровнено по ширине страницы."]
  ];

  for (const [selector, description] of changes) {
    const section = document.querySelector(selector);
    if (!section) {
      continue;
    }

    section.classList.add("debug-changed");

    const marker = document.createElement("span");
    marker.className = "debug-marker";
    marker.dataset.change = description;
    marker.title = description;
    marker.tabIndex = 0;
    marker.setAttribute("role", "img");
    marker.setAttribute("aria-label", description);
    section.append(marker);
  }
})();
