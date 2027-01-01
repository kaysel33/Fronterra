
// Переключатель дат

(async function () {
    const $ = id => document.getElementById(id);

    const status = $('status');
    const select = $('date');
    const slider = $('slider');

    const objects = L.layerGroup().addTo(map);

    L.control.layers(
        {
            'Спутник': satellite,
            'Карта': streets
        },
        {
            'Границы стран и областей': borders,
            'Названия населённых пунктов': placeLabels,
            'Основные объекты': objects
        },
        { collapsed: true }
    ).addTo(map);

    const label = file => file.replace(/\.kmz$/i, '');

    const sortKey = file =>
        label(file).split('.').reverse().join('');

    let files = [];
    let current = 0;
    let request = 0;
    let fitted = false;

    async function show(index) {
        current = Math.max(0, Math.min(files.length - 1, index));

        select.value = slider.value = current;

        $('prev').disabled = current === 0;
        $('next').disabled = current === files.length - 1;

        const id = ++request;
        const selectedFile = files[current];
        const previousFile = current > 0 ? files[current - 1] : null;

        status.textContent = 'Загрузка ' + label(selectedFile) + '…';

        try {
            const layer = await loadLayer(selectedFile);

            if (id !== request) return;

            map.closePopup();

            objects.clearLayers().addLayer(layer);

            // Сравнение с предыдущей датой
            if (previousFile && typeof ProgressLayer !== 'undefined') {
                await ProgressLayer.update(previousFile, selectedFile);

                if (id !== request) return;
            }

            if (!fitted && layer.getLayers().length) {
                map.fitBounds(layer.getBounds(), {
                    padding: [25, 25],
                    maxZoom: 13
                });

                fitted = true;
            }

            status.textContent =
                label(selectedFile) +
                ': объектов ' +
                layer.getLayers().length;

        } catch (e) {
            if (id !== request) return;

            objects.clearLayers();

            status.textContent = 'Ошибка: ' + e.message;

            console.error(e);
        }
    }

    try {
        const response = await fetch('js/index.json', {
            cache: 'no-cache'
        });

        if (!response.ok) {
            throw new Error('Не найден js/index.json');
        }

        files = (await response.json()).sort(
            (a, b) => sortKey(a).localeCompare(sortKey(b))
        );

        if (!files.length) {
            throw new Error('В папке js нет файлов KMZ');
        }

    } catch (e) {
        status.textContent = 'Ошибка: ' + e.message;
        console.error(e);
        return;
    }

    files.forEach((file, index) => {
        select.add(new Option(label(file), index));
    });

    slider.max = files.length - 1;

    select.onchange = () => show(Number(select.value));
    slider.oninput = () => show(Number(slider.value));

    $('prev').onclick = () => show(current - 1);
    $('next').onclick = () => show(current + 1);

    show(files.length - 1);
})();

