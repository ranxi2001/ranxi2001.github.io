(() => {
    const modal = document.getElementById('searchModal');
    const input = document.getElementById('searchInput');
    const results = document.getElementById('searchResult');
    let entries;
    let pending;

    async function fetchIndex() {
        const response = await fetch(modal.dataset.index);
        if (!response.ok) throw new Error('Search index unavailable');
        const xml = new DOMParser().parseFromString(await response.text(), 'application/xml');
        if (xml.querySelector('parsererror')) throw new Error('Invalid search index');
        return Array.from(xml.querySelectorAll('entry'), entry => {
            const title = entry.querySelector('title').textContent.trim();
            const content = entry.querySelector('content')?.textContent.replace(/<[^>]+>/g, '').trim() || '';
            return {title, content, titleLower: title.toLowerCase(), contentLower: content.toLowerCase(),
                url: entry.querySelector('url').textContent};
        });
    }

    function render() {
        results.replaceChildren();
        const words = input.value.trim().toLowerCase().split(/[\s-]+/).filter(Boolean);
        if (!words.length) return;
        const list = document.createElement('ul');
        list.className = 'search-result-list';
        const literal = words.map(word => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
        const highlights = new RegExp(literal.join('|'), 'gi');
        for (const entry of entries) {
            if (!words.every(word => entry.titleLower.includes(word) || entry.contentLower.includes(word))) continue;
            const item = document.createElement('li');
            const link = document.createElement('a');
            link.className = 'search-result-title';
            link.href = new URL(entry.url, new URL(modal.dataset.index, document.baseURI)).href;
            link.textContent = entry.title;
            item.append(link);
            const start = Math.max(0, entry.contentLower.indexOf(words[0]) - 20);
            const snippet = entry.content.slice(start, start + 100);
            const paragraph = document.createElement('p');
            paragraph.className = 'search-result';
            let end = 0;
            for (const match of snippet.matchAll(highlights)) {
                const mark = document.createElement('em');
                mark.className = 'search-keyword';
                mark.textContent = match[0];
                paragraph.append(snippet.slice(end, match.index), mark);
                end = match.index + match[0].length;
            }
            paragraph.append(snippet.slice(end) + '…');
            item.append(paragraph);
            list.append(item);
        }
        results.append(list);
    }

    async function search() {
        if (entries) return render();
        if (pending) return;
        results.textContent = '正在加载搜索索引…';
        try {
            pending = fetchIndex();
            entries = await pending;
            render();
        } catch {
            results.textContent = '索引加载失败，请重新打开搜索或输入关键词重试。';
        } finally {
            pending = null;
        }
    }
    modal.addEventListener('search-open', search);
    input.addEventListener('input', search);
})();
