from typing import Any

from app.normalize.raw import arr, at, first_defined, http_url, obj, text


def _item(raw: Any) -> dict[str, Any] | None:
    article = obj(raw)
    headline = text(article.get("headline"))
    url = http_url(at(article, "links", "web", "href"))
    if not headline or not url:
        return None
    image = obj(at(article, "images", 0))
    image_url = http_url(image.get("url"))
    return {
        "id": first_defined(text(article.get("id")), url),
        "headline": headline,
        "description": text(article.get("description")),
        "published": text(article.get("published")),
        "url": url,
        "image": (
            {"url": image_url, "alt": first_defined(text(image.get("alt")), text(image.get("caption")), "")}
            if image_url
            else None
        ),
        "byline": text(article.get("byline")),
    }


def normalize_news(raw: Any) -> list[dict[str, Any]]:
    seen: set[str] = set()
    news = []
    for item in map(_item, arr(obj(raw).get("articles"))):
        if item is None or item["url"] in seen:
            continue
        seen.add(item["url"])
        news.append(item)
    return news
