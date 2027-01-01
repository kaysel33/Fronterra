// Календарь выбора даты: активны только дни, для которых есть KMZ
function createCalendar(labels, onPick) {
    const $ = id => document.getElementById(id);
    const panel = $('calendar');
    const days = $('days');
    const trigger = $('date');

    // «дд.мм.гггг» → Date
    const dates = labels.map(text => {
        const [d, m, y] = text.split('.').map(Number);
        return new Date(y, m - 1, d);
    });
    const monthOf = date => date.getFullYear() * 12 + date.getMonth();
    const first = monthOf(dates[0]);
    const last = monthOf(dates[dates.length - 1]);
    const indexByDay = new Map(dates.map((date, i) => [date.toDateString(), i]));

    let selected = dates.length - 1;
    let month = last;

    function render() {
        const year = Math.floor(month / 12);
        const number = month % 12;
        const name = new Date(year, number, 1).toLocaleDateString('ru-RU', { month: 'long' });

        $('monthTitle').textContent = name[0].toUpperCase() + name.slice(1) + ' ' + year;
        $('monthPrev').disabled = month <= first;
        $('monthNext').disabled = month >= last;

        days.textContent = '';
        const offset = (new Date(year, number, 1).getDay() + 6) % 7; // неделя с понедельника
        const length = new Date(year, number + 1, 0).getDate();

        for (let i = 0; i < offset; i++) days.appendChild(document.createElement('span'));

        for (let day = 1; day <= length; day++) {
            const index = indexByDay.get(new Date(year, number, day).toDateString());
            const button = document.createElement('button');
            button.type = 'button';
            button.textContent = day;
            button.disabled = index === undefined;
            if (index !== undefined) {
                button.setAttribute('aria-label', labels[index]);
                if (index === selected) button.setAttribute('aria-current', 'date');
                button.onclick = () => {
                    close(true);
                    onPick(index);
                };
            }
            days.appendChild(button);
        }
    }

    function open() {
        month = monthOf(dates[selected]);
        render();
        panel.hidden = false;
        trigger.setAttribute('aria-expanded', 'true');
        days.querySelector('[aria-current]')?.focus();
    }

    function close(restoreFocus) {
        if (panel.hidden) return;
        panel.hidden = true;
        trigger.setAttribute('aria-expanded', 'false');
        if (restoreFocus) trigger.focus();
    }

    // Вызывается при любой смене даты (стрелки или календарь)
    function select(index) {
        selected = index;
        $('dateText').textContent = labels[index];
        if (!panel.hidden) {
            month = monthOf(dates[index]);
            render();
        }
    }

    trigger.onclick = () => (panel.hidden ? open() : close());
    $('monthPrev').onclick = () => { month--; render(); };
    $('monthNext').onclick = () => { month++; render(); };

    // composedPath: нажатая кнопка дня может быть уже удалена из DOM
    document.addEventListener('pointerdown', e => {
        if (!e.composedPath().includes(panel.closest('nav'))) close();
    }, true);
    document.addEventListener('keydown', e => {
        if (e.key === 'Escape') close(true);
    });

    return { select };
}
