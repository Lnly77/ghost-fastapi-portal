# Тест парсинга расписания (harmonogramy.ideis.pl)

## Установка
    pip install -r requirements.txt
    playwright install chromium        # required only for browser mode

## Запуск (подставь СВОЮ ссылку на расписание или ID потока)
    python test_parser.py                                   # run the parser check offline
    python test_run.py https://harmonogramy.ideis.pl/Plany/PlanyTokow/<ID> --method plain
    python test_run.py <ID> --method browser                # use Playwright
    python test_run.py <ID>                                 # auto: browser for semester, plain for short periods

Полезные флаги: --period {today,week,upcoming,semester}  --days 14  --filter Cw1S
                --save raw.csv  --show-browser (видеть окно браузера)

## Как читать результат
- plain: Content-Type = HTML или 0 занятий -> способ без браузера не работает, нужен browser.
- browser: должно быть "клик ...: OK", XHR после клика > 0, HTTP 200 и список занятий.
- Если оба не сработали - пришли вывод целиком.
