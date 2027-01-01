
const ProgressLayer = (() => {
    let hatchLayer = null;
    let enabled = false;
    let calculating = false;
    let calculationId = 0;
    let lastOldFile = null;
    let lastNewFile = null;

    const pattern = new L.StripePattern({
        weight: 3,
        spaceWeight: 5,
        color: "#ff2525",
        opacity: 0.9,
        angle: 45
    });

    pattern.addTo(map);

    // Загрузка KMZ
    async function loadKMZ(filename) {
        console.group(`📦 Загрузка KMZ: ${filename}`);

        try {
            const url = new URL(
                './js/' + encodeURIComponent(filename),
                document.baseURI
            );

            console.log("Адрес файла:", url.href);

            const response = await fetch(url, {
                cache: "no-store"
            });

            console.log("HTTP статус:", response.status);

            if (!response.ok) {
                throw new Error(`Не удалось загрузить ${filename}`);
            }

            const buffer = await response.arrayBuffer();

            console.log("Размер файла:", buffer.byteLength, "байт");

            const zip = await JSZip.loadAsync(buffer);

            console.log("Содержимое архива:", Object.keys(zip.files));

            const kmlFile = Object.values(zip.files).find(file =>
                /\.kml$/i.test(file.name)
            );

            if (!kmlFile) {
                throw new Error("В KMZ отсутствует KML");
            }

            console.log("Найден KML:", kmlFile.name);

            const kmlText = await kmlFile.async("text");

            const kml = new DOMParser().parseFromString(
                kmlText,
                "text/xml"
            );

            if (kml.querySelector("parsererror")) {
                throw new Error("Ошибка чтения KML");
            }

            const data = toGeoJSON.kml(kml);

            console.log(
                "Всего объектов после преобразования:",
                data.features.length
            );

            console.groupEnd();

            return data;

        } catch (error) {
            console.error("Ошибка загрузки KMZ:", error);
            console.groupEnd();
            throw error;
        }
    }

    // Поиск полигонов Оккупация
    function getOccupiedFeatures(data, filename) {
        console.log("ВСЕ СВОЙСТВА ОБЪЕКТОВ:", data.features.map(f => ({
    name: f.properties?.name,
    properties: f.properties,
    geometry: f.geometry?.type
})));
        console.group(`🔎 Поиск полигонов: ${filename}`);

        const features = data.features || [];
        const occupied = [];

        console.log("Всего объектов:", features.length);

        features.forEach((feature, index) => {
            const properties = feature.properties || {};
            const name = String(properties.name || "").trim();

            console.group(`Объект №${index + 1}: ${name || "БЕЗ НАЗВАНИЯ"}`);

            console.log("Название:", name);
            console.log("Тип геометрии:", feature.geometry?.type);
            console.log("Все свойства:", properties);

            if (!name.toLowerCase().startsWith("оккупация")) {
                console.warn("❌ НЕ ОБНАРУЖЕН: название не начинается с «Оккупация»");
                console.groupEnd();
                return;
            }

            if (!feature.geometry) {
                console.warn("❌ НЕ ОБНАРУЖЕН: отсутствует геометрия");
                console.groupEnd();
                return;
            }

            if (
                feature.geometry.type !== "Polygon" &&
                feature.geometry.type !== "MultiPolygon"
            ) {
                console.warn(
                    "❌ НЕ ОБНАРУЖЕН: неподходящий тип геометрии"
                );

                console.groupEnd();
                return;
            }

            console.log("✅ ОБНАРУЖЕН ПОЛИГОН ОККУПАЦИИ");
            console.log("Тип:", feature.geometry.type);

            occupied.push(feature);

            console.groupEnd();
        });

        console.log("Найдено полигонов Оккупации:", occupied.length);
        console.groupEnd();

        return occupied;
    }

    // Объединение геометрий
    function unionFeatures(features, filename) {
        console.group(`🧩 Объединение полигонов: ${filename}`);

        if (!features.length) {
            console.warn("Нет полигонов для объединения");
            console.groupEnd();
            return null;
        }

        let result = features[0];

        console.log("Начальная геометрия:", result.geometry.type);

        for (let i = 1; i < features.length; i++) {
            console.log(
                `Объединение ${i + 1} из ${features.length}`
            );

            try {
                result = turf.union(
                    turf.featureCollection([
                        result,
                        features[i]
                    ])
                );

                if (!result) {
                    console.warn("Объединение вернуло пустой результат");
                    console.groupEnd();
                    return null;
                }

                console.log("✅ Геометрии объединены");

            } catch (error) {
                console.error(
                    `❌ Ошибка объединения полигона №${i + 1}:`,
                    error
                );
            }
        }

        console.log("Итоговый тип геометрии:", result.geometry.type);
        console.log("Объединение завершено");

        console.groupEnd();

        return result;
    }

    // Расчёт продвижения
    async function calculate(oldFile, newFile) {
        console.group("📐 РАСЧЁТ ПРОДВИЖЕНИЯ");

        console.log("Старая дата:", oldFile);
        console.log("Новая дата:", newFile);

        const [oldData, newData] = await Promise.all([
            loadKMZ(oldFile),
            loadKMZ(newFile)
        ]);

        console.log("Оба KMZ успешно загружены");

        const oldFeatures = getOccupiedFeatures(oldData, oldFile);
        const newFeatures = getOccupiedFeatures(newData, newFile);

        console.log("Полигонов на старой дате:", oldFeatures.length);
        console.log("Полигонов на новой дате:", newFeatures.length);

        const oldGeometry = unionFeatures(oldFeatures, oldFile);
        const newGeometry = unionFeatures(newFeatures, newFile);

        if (!newGeometry) {
            console.warn("❌ Нет новой геометрии Оккупации");
            console.groupEnd();
            return null;
        }

        if (!oldGeometry) {
            console.warn(
                "⚠️ Старая геометрия отсутствует. Будет показана вся новая территория"
            );

            console.groupEnd();
            return newGeometry;
        }

        console.log("Вычисление разницы геометрий...");
        console.log("Формула: новая территория − старая территория");

        const progress = turf.difference(
            turf.featureCollection([
                newGeometry,
                oldGeometry
            ])
        );

        if (!progress) {
            console.log("ℹ️ Новых территорий не обнаружено");
        } else {
            console.log("✅ Новая территория обнаружена");
            console.log("Тип результата:", progress.geometry.type);
        }

        console.groupEnd();

        return progress;
    }

    // Обновление слоя
    async function update(oldFile, newFile) {
        const id = ++calculationId;

        lastOldFile = oldFile;
        lastNewFile = newFile;

        calculating = true;

        console.group("🔴 ОБНОВЛЕНИЕ ШТРИХОВКИ");
        console.log("Расчёт №:", id);

        if (hatchLayer) {
            map.removeLayer(hatchLayer);
            hatchLayer = null;

            console.log("Предыдущая штриховка удалена");
        }

        try {
            const progress = await calculate(oldFile, newFile);

            if (id !== calculationId) {
                console.warn("Результат устарел, расчёт отменён");
                return;
            }

            if (!progress || !progress.geometry) {
                console.warn("Штриховка не создана: новых территорий нет");
                return;
            }

            console.log("Создание GeoJSON-слоя...");

            hatchLayer = L.geoJSON(progress, {
                style: {
                    fillPattern: pattern,
                    fillOpacity: 0.8,
                    color: "#ff2525",
                    weight: 0.5,
                    opacity: 0.8
                }
            });

            console.log(
                "Полигонов в слое:",
                hatchLayer.getLayers().length
            );

            if (enabled) {
                hatchLayer.addTo(map);
                console.log("✅ Штриховка добавлена на карту");
            } else {
                console.log("Штриховка рассчитана, но слой выключен");
            }

        } catch (error) {
            console.error("❌ ОШИБКА РАСЧЁТА:", error);

        } finally {
            calculating = false;
            console.log("Расчёт завершён");
            console.groupEnd();
        }
    }

    // Переключатель отображения
    function toggle() {
        enabled = !enabled;

        console.log(
            enabled
                ? "Штриховка включена"
                : "Штриховка выключена"
        );

        if (!enabled) {
            if (hatchLayer) {
                map.removeLayer(hatchLayer);
            }

            return enabled;
        }

        if (hatchLayer) {
            hatchLayer.addTo(map);
        } else if (
            lastOldFile &&
            lastNewFile &&
            !calculating
        ) {
            update(lastOldFile, lastNewFile);
        } else if (!lastOldFile || !lastNewFile) {
            console.warn(
                "Сначала выбери дату, у которой есть предыдущая дата"
            );
        }

        return enabled;
    }

    return {
        update,
        toggle
    };
})();

window.ProgressLayer = ProgressLayer;
