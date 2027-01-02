// Линейка: клик ставит точку, точки можно перетаскивать, нажатие на точку удаляет её
(function () {
    const svg = d => '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">' + d + '</svg>';
    const RULER = svg('<path d="M21.3 8.7 8.7 21.3a1 1 0 0 1-1.4 0l-4.6-4.6a1 1 0 0 1 0-1.4L15.3 2.7a1 1 0 0 1 1.4 0l4.6 4.6a1 1 0 0 1 0 1.4Z"/><path d="m7.5 10.5 2 2m1-5 2 2m1-5 2 2m-11 9 2 2"/>');
    const UNDO = svg('<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>');
    const TRASH = svg('<path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>');

    const css = document.createElement('style');
    css.textContent = `
.ruler-button{display:flex!important;align-items:center;justify-content:center}
.ruler-button.active,.ruler-button.active:hover{background:#14191e;color:#fff}
.ruler-panel{position:absolute;z-index:1000;top:58px;left:50%;transform:translateX(-50%);display:flex;align-items:center;gap:6px;padding:6px 6px 6px 14px;border-radius:10px;background:rgba(20,25,30,.92);color:#fff;box-shadow:0 2px 12px #0005;font-size:14px;white-space:nowrap;font-variant-numeric:tabular-nums}
.ruler-panel[hidden]{display:none}
.ruler-panel span{margin-right:6px}
.ruler-panel button{display:flex;align-items:center;justify-content:center;width:36px;height:34px;border:0;border-radius:8px;background:#ffffff1a;color:#fff;cursor:pointer}
.ruler-panel button:disabled{opacity:.3;cursor:default}
.ruler-point{box-sizing:border-box;border:3px solid #14191e;border-radius:50%;background:#fff;box-shadow:0 0 0 1px #fff}
.ruler-label{padding:2px 6px;border:0;border-radius:6px;background:rgba(20,25,30,.9);color:#fff;font:500 12px Inter,sans-serif;box-shadow:none}
.ruler-label::before{display:none}
.ruler-on,.ruler-on .leaflet-interactive{cursor:crosshair!important}`;
    document.head.appendChild(css);

    const pane = map.createPane('ruler');
    pane.style.zIndex = 460;
    pane.style.pointerEvents = 'none';
    const renderer = L.svg({ pane: 'ruler' });

    const lines = L.layerGroup().addTo(map);
    const dots = L.layerGroup().addTo(map);
    let points = [];
    let active = false;

    const format = m => m < 1000
        ? Math.round(m) + ' м'
        : (m / 1000).toFixed(m < 100000 ? 2 : 1).replace('.', ',') + ' км';

    const panel = document.createElement('div');
    panel.className = 'ruler-panel';
    panel.hidden = true;
    panel.innerHTML = '<span aria-live="polite"></span>'
        + '<button type="button" title="Убрать последнюю точку" aria-label="Убрать последнюю точку">' + UNDO + '</button>'
        + '<button type="button" title="Очистить" aria-label="Очистить">' + TRASH + '</button>';
    document.body.appendChild(panel);
    const [undo, clear] = panel.querySelectorAll('button');

    function drawLines() {
        lines.clearLayers();
        let total = 0;
        for (let i = 1; i < points.length; i++) {
            const segment = [points[i - 1], points[i]];
            const length = map.distance(...segment);
            total += length;
            const style = { renderer, interactive: false };
            lines.addLayer(L.polyline(segment, { ...style, color: '#14191e', weight: 5 }));
            lines.addLayer(L.polyline(segment, { ...style, color: '#fff', weight: 2 })
                .bindTooltip(format(length), { permanent: true, direction: 'center', className: 'ruler-label' }));
        }
        panel.querySelector('span').textContent = points.length < 2 ? 'Поставьте точки на карте' : 'Всего: ' + format(total);
        undo.disabled = clear.disabled = !points.length;
    }

    function draw() {
        dots.clearLayers();
        points.forEach((point, i) => {
            const marker = L.marker(point, {
                draggable: true,
                icon: L.divIcon({ className: 'ruler-point', iconSize: [14, 14] })
            });
            marker.on('drag', () => { points[i] = marker.getLatLng(); drawLines(); });
            marker.on('click', () => { points.splice(i, 1); draw(); });
            dots.addLayer(marker);
        });
        drawLines();
    }

    // Клик перехватывается на фазе захвата, раньше всех слоёв карты:
    // иначе полигон забирает его себе и открывает своё окно
    const container = map.getContainer();
    let pressed = null;
    container.addEventListener('pointerdown', e => { pressed = [e.clientX, e.clientY]; }, true);
    container.addEventListener('click', e => {
        if (!active || e.target.closest('.leaflet-control-container, .ruler-point')) return;
        e.stopPropagation();
        // это было перемещение карты, а не клик
        if (pressed && Math.hypot(e.clientX - pressed[0], e.clientY - pressed[1]) > 15) return; // палец дрожит сильнее мыши

        const here = map.mouseEventToContainerPoint(e);
        const last = points[points.length - 1];
        // двойной клик не должен ставить две точки в одном месте
        if (last && map.latLngToContainerPoint(last).distanceTo(here) < 4) return;
        points.push(map.containerPointToLatLng(here));
        draw();
    }, true);

    // во время измерения окна объектов не открываются
    const closePopup = () => map.closePopup();
    let button;

    function setActive(value) {
        if (value === active) return;
        active = value;
        button.classList.toggle('active', active);
        button.setAttribute('aria-pressed', active);
        panel.hidden = !active;
        map.getContainer().classList.toggle('ruler-on', active);
        const method = active ? 'on' : 'off';
        map[method]('popupopen', closePopup);
        map.doubleClickZoom[active ? 'disable' : 'enable']();
        // страховка: окно объекта не должно сдвигать камеру во время измерения
        L.Popup.prototype.options.autoPan = !active;
        if (active) map.closePopup();
        else points = [];
        draw();
    }

    const Control = L.Control.extend({
        onAdd() {
            const box = L.DomUtil.create('div', 'leaflet-bar');
            button = L.DomUtil.create('a', 'ruler-button', box);
            button.href = '#';
            button.title = 'Линейка';
            button.setAttribute('role', 'button');
            button.setAttribute('aria-label', 'Линейка');
            button.setAttribute('aria-pressed', 'false');
            button.innerHTML = RULER;
            L.DomEvent.disableClickPropagation(box);
            L.DomEvent.on(button, 'click', e => { L.DomEvent.preventDefault(e); setActive(!active); });
            return box;
        }
    });
    new Control({ position: 'bottomright' }).addTo(map);

    undo.onclick = () => { points.pop(); draw(); };
    clear.onclick = () => { points = []; draw(); };
    document.addEventListener('keydown', e => { if (e.key === 'Escape') setActive(false); });
})();
