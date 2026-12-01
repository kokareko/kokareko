// Kokareko live news feed: Google News RSS headlines with publisher links.
// This function does not copy full publisher articles. It returns RSS headline/description metadata.
const FEEDS = {
  'For You': 'https://news.google.com/rss?hl=en-IN&gl=IN&ceid=IN:en',
  'India': 'https://news.google.com/rss/headlines/section/topic/NATION?hl=en-IN&gl=IN&ceid=IN:en',
  'World': 'https://news.google.com/rss/headlines/section/topic/WORLD?hl=en-IN&gl=IN&ceid=IN:en',
  'Business': 'https://news.google.com/rss/headlines/section/topic/BUSINESS?hl=en-IN&gl=IN&ceid=IN:en',
  'Technology': 'https://news.google.com/rss/headlines/section/topic/TECHNOLOGY?hl=en-IN&gl=IN&ceid=IN:en',
  'Sports': 'https://news.google.com/rss/headlines/section/topic/SPORTS?hl=en-IN&gl=IN&ceid=IN:en',
  'Entertainment': 'https://news.google.com/rss/headlines/section/topic/ENTERTAINMENT?hl=en-IN&gl=IN&ceid=IN:en'
};
function decode(s='') { return s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,'$1').replace(/&nbsp;|&#160;/gi,' ').replace(/&amp;/g,'&').replace(/&quot;/g,'\"').replace(/&#39;|&apos;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim(); }
function imageUrl(block) {
  const patterns = [/<media:content[^>]+url=[\"']([^\"']+)[\"']/i, /<media:thumbnail[^>]+url=[\"']([^\"']+)[\"']/i, /<enclosure[^>]+url=[\"']([^\"']+)[\"']/i, /<img[^>]+src=[\"']([^\"']+)[\"']/i];
  for (const re of patterns) { const m = block.match(re); if (m && /^https:\/\//i.test(m[1])) return m[1].replace(/&amp;/g, '&'); }
  return '';
}
function tag(block, name) { const m=block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${name}>`,'i')); return m ? decode(m[1]) : ''; }
exports.handler = async (event) => {
  const category = (event.queryStringParameters || {}).category || 'For You';
  const feed = FEEDS[category] || FEEDS['For You'];
  try {
    const response = await fetch(feed, { headers: { 'User-Agent': 'KokarekoNews/0.1 (+https://kokareko.com)' } });
    if (!response.ok) throw new Error(`News feed returned ${response.status}`);
    const xml = await response.text();
    const items = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/gi)].map(m => {
      const b=m[1]; const title=tag(b,'title'); const description=tag(b,'description');
      const link=tag(b,'link'); const pubDate=tag(b,'pubDate'); const image=imageUrl(b);
      const source=tag(b,'source') || (title.includes(' - ') ? title.split(' - ').pop() : 'News source');
      const cleanTitle=title.includes(' - ') ? title.slice(0,title.lastIndexOf(' - ')) : title;
      return { title: cleanTitle, description, link, pubDate, source, category, image };
    }).filter(x=>x.title && x.link);
    const seen=new Set();
    const unique=items.filter(x=>{const k=x.title.toLowerCase();if(seen.has(k))return false;seen.add(k);return true;}).slice(0,35);
    return { statusCode:200, headers:{'content-type':'application/json; charset=utf-8','cache-control':'public, max-age=300','access-control-allow-origin':'*'}, body:JSON.stringify({category, updatedAt:new Date().toISOString(), stories:unique}) };
  } catch (e) {
    return { statusCode:502, headers:{'content-type':'application/json; charset=utf-8','access-control-allow-origin':'*'}, body:JSON.stringify({error:'Unable to load the live news feed right now.', detail:e.message}) };
  }
};
