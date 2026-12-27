// Edit this file (or export a new copy from admin.html) to manage the website.
// Each file needs EITHER:
//   "url" - public download (anyone with the link can get it), OR
//   "key" - private file stored in the Cloudflare Worker (protected).
window.SITE_DATA = {
  "channel": {
    "name": "Technical Sandy",
    "description": "Clear lessons, revision notes and exam practice. Download the material that goes with each video.",
    "logo": "assets/logo.svg",
    "url": "https://youtube.com/@mr.yaduvanshi____?si=IobQ3gH5wEf2duUu"
  },
  "announcement": "New material download",
  "categories": ["Notes", "Question Papers", "Guides"],
  "files": [
    {
      "id": "sample-notes",
      "title": "Sample Study Notes",
      "description": "A sample PDF so you can test the download flow. Replace it with your own notes.",
      "category": "Notes",
      "format": "PDF",
      "size": "1 KB",
      "thumbnail": "assets/thumb-notes.svg",
      "url": "https://drive.google.com/drive/folders/1pzOTC2vfzOjgOOmUGwybqoVWvuOwPCxn"
    },
    {
      "id": "sample-paper",
      "title": "Sample Question Paper Pack",
      "description": "A sample ZIP containing a practice paper.",
      "category": "Question Papers",
      "format": "ZIP",
      "size": "1 KB",
      "thumbnail": "assets/thumb-paper.svg",
      "url": "downloads/sample-paper.zip"
    }
  ]
};
