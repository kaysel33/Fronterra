# Fronterra Map

## Запуск
Нужны Python 3 и интернет. Windows: дважды щёлкните `start.bat`. macOS/Linux: `python3 start.py`.
Открывать `index.html` двойным щелчком нельзя: браузер не даст прочитать KMZ.

## Новая дата
Положите файл `дд.мм.гггг.kmz` в папку `data` и обновите страницу.
Для хостинга перед загрузкой выполните `python start.py --update`.

## Структура
- `index.html` — страница
- `css/style.css` — оформление
- `js/basemap.js` — подложки, границы, подписи
- `js/data.js` — чтение KMZ
- `js/timeline.js` — переключатель дат
- `data/` — KMZ и список `index.json`
