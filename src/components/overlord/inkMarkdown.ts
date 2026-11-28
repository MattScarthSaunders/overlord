/** The overlord's writing: plain text with a little markdown. */

/** Markdown links, then bare web addresses (not ending in trailing punctuation). */
const linkPattern = /\[([^\]\n]+)\]\((https?:\/\/[^\s)]+|mailto:[^\s)]+)\)|(https?:\/\/[^\s<]*[^\s<.,;:!?)\]'*_`])/g;

/** Escape, then allow links, **bold**, `code` and line breaks. */
export function inkMarkdown(text: string): string {
    const escape = (value: string) => value
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;');
    const styled = (value: string) => escape(value)
        .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
        .replace(/`([^`]+)`/g, '<code>$1</code>');
    let html = '';
    let last = 0;
    for (const match of text.matchAll(linkPattern)) {
        const [whole, label, labelledUrl, bareUrl] = match;
        const url = labelledUrl ?? bareUrl!;
        html += styled(text.slice(last, match.index));
        html += `<a class="ink-link" href="${escape(url)}" title="${escape(url)}">${styled(label ?? url)}</a>`;
        last = match.index + whole.length;
    }
    return html + styled(text.slice(last));
}
