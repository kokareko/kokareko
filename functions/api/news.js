function jsonResponse(body, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'public, max-age=60, s-maxage=60',
      ...extraHeaders
    }
  });
}

function cleanSummary(value, title = '') {
  let text = String(value || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  if (title && text.toLowerCase() === title.toLowerCase()) return '';
  return text.length > 520 ? text.slice(0, 517).trimEnd() + '…' : text;
}

async function geminiUrlSummary(story, apiKey) {
  if (!apiKey || !story?.link) return '';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6500);
  try {
    const prompt = [
      'Read the public news article at the URL below using URL Context.',
      'Write a neutral, factual summary of 45–60 words for a short-form news app.',
      'Use only facts actually present in the article. Do not add outside knowledge or unsupported details.',
      'If the article cannot be retrieved or there is not enough information, reply exactly ARTICLE_UNAVAILABLE.',
      'Headline: ' + (story.title || ''),
      'Publisher: ' + (story.source || ''),
      'Article URL: ' + story.link
    ].join('\n');

    const response = await fetch(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite:generateContent',
      {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'content-type': 'application/json',
          'x-goog-api-key': apiKey
        },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          tools: [{ url_context: {} }],
          generationConfig: { temperature: 0.15, maxOutputTokens: 150 }
        })
      }
    );

    if (!response.ok) return '';
    const data = await response.json();
    const candidate = data?.candidates?.[0];
    const metadata = candidate?.urlContextMetadata?.urlMetadata || [];
    const retrieved = metadata.some(item =>
      String(item.urlRetrievalStatus || '').includes('SUCCESS')
    );
    if (!retrieved) return '';

    const raw = (candidate?.content?.parts || [])
      .map(part => part.text || '')
      .join(' ')
      .trim();
    if (!raw || /ARTICLE_UNAVAILABLE/i.test(raw)) return '';

    const summary = cleanSummary(raw, story.title || '');
    const words = summary.split(/\s+/).filter(Boolean);
    return words.length >= 25 && words.length <= 80 ? summary : '';
  } catch (_) {
    return '';
  } finally {
    clearTimeout(timer);
  }
}

export async function onRequestGet(context) {
  const requestUrl = new URL(context.request.url);
  const category = requestUrl.searchParams.get('category') || 'For You';
  const dataUrl = context.env?.NEWS_DATA_URL;

  if (!dataUrl) {
    return jsonResponse({
      error: 'News data source is not configured yet. Add NEWS_DATA_URL in Cloudflare Pages settings.',
      stories: []
    }, 503);
  }

  try {
    const upstreamUrl = new URL(dataUrl);
    upstreamUrl.searchParams.set('category', category);

    const upstream = await fetch(upstreamUrl.toString(), {
      redirect: 'follow',
      headers: { accept: 'application/json' }
    });

    if (!upstream.ok) {
      return jsonResponse({
        error: 'Headline service returned HTTP ' + upstream.status,
        stories: []
      }, 502);
    }

    const text = await upstream.text();
    if (!/^\s*[\[{]/.test(text)) {
      return jsonResponse({
        error: 'Headline service did not return JSON. Check that the Apps Script web app is deployed for anyone.',
        stories: []
      }, 502);
    }

    const data = JSON.parse(text);
    if (data.error) {
      return jsonResponse({ error: data.error, stories: [] }, 503);
    }

    const stories = Array.isArray(data.stories) ? data.stories : [];
    const geminiKey = context.env?.GEMINI_API_KEY;

    // AI summaries remain optional. The first MVP works without a Gemini key.
    if (geminiKey && stories.length) {
      let cursor = 0;
      const targets = stories.slice(0, 8);
      const workers = Array.from({ length: 3 }, async () => {
        while (cursor < targets.length) {
          const story = targets[cursor++];
          const summary = await geminiUrlSummary(story, geminiKey);
          if (summary) {
            story.description = summary;
            story.descriptionType = 'ai-summary';
          }
        }
      });
      await Promise.all(workers);
    }

    return jsonResponse({
      category,
      updatedAt: data.updatedAt || new Date().toISOString(),
      provider: data.provider || 'GDELT DOC API via Google Apps Script',
      attribution: data.attribution || 'News discovery data provided by the GDELT Project',
      stories: stories.map(story => ({
        title: String(story.title || ''),
        description: String(story.description || ''),
        link: String(story.link || ''),
        pubDate: String(story.pubDate || ''),
        source: String(story.source || ''),
        category: category,
        image: ''
      })).filter(story => story.title && /^https?:\/\//i.test(story.link))
    });
  } catch (error) {
    return jsonResponse({
      error: 'Unable to retrieve the saved Kokareko news snapshot.',
      detail: String(error?.message || error),
      stories: []
    }, 502);
  }
}
