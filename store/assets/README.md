# The pictures and videos of the App Store page

One tool makes all of them, in the 50 languages of the App Store (#338): four iPhone and three iPad screenshots, the preview film, the header at the top of the page and the picture in search results.

```
python3 store/assets/make_store.py                       # everything, about 10 minutes
python3 store/assets/make_store.py uk de-DE              # just these languages
python3 store/assets/make_store.py --only header ar-SA   # iphone, ipad, film, header or search
```

Out, per language, in `store/assets/out/<locale>/` (not in git):

| File | What | Size |
| --- | --- | --- |
| `iphone-1..4.png` | Feed, article, question, topic | 1320×2868 |
| `ipad-1..3.png` | Feed, article, question | 2064×2752 |
| `film.mp4` | App preview: 18–19 s of the real app with one line at a time, silent | 886×1920 |
| `header.mp4` | Product page header, an 8 s loop without sound | 3840×1646 |
| `header-iphone.jpg` | The part of it an iPhone shows (x 555–3285), to check by eye | – |
| `search.png` | Search results picture | 3840×2560 |

- **Words:** `texts.json`, per language. `art.html` sets them in Chrome, so Arabic, Hebrew, Urdu, the Indian scripts, Thai, Chinese, Japanese and Korean are drawn properly; a long line gets smaller until it fits.
- **App screens:** `screens/`, taken on 8 Dec 2026 in the simulator (iPhone 18 Pro Max, iPad Pro 13-inch) from the real app on `main`, reading our live API through a local proxy that cuts the feed to twelve chosen real articles, texts and times untouched. They exist in the four languages the news comes in; every other page shows the English app (Catalan the Spanish one), and its description says which languages the app has. No AI answer is shown: the pictures stop at the question screen. On the iPhone stills the tool draws the black island that screenshots leave out; on the iPad ones the simulator's window handle in the corner was painted over.
- **Safe areas (Apple's):** header 1646×661 at (1097, 493), search 2168×1030 at (836, 765). Right-to-left languages get the mirror image.
- Needs Python 3 with Pillow, ffmpeg, Google Chrome and the macOS fonts.
- Uploading, review and placement: `~/Documents/independence-army-alarm/products/army-alarm/store/ASSET-PLAYBOOK.md` (Yurii's Mac). A header or search picture that Apple approved shows only once it is placed on the page. Nothing is uploaded without Yurii's yes.

`make_assets.py` and `texts.py` made the header and search pictures of 1.0.1; the Google Play pictures (`store/play/make_play_assets.py`) still use them.
