# Appendix C · GitHub commit histories

The report dates these screenshots to 19 December 2026. The 63 JPEGs show 392 rows across 18 pages and 14 branches. Counting each full commit ID once gives 166 commits. Shared ancestors appear in each branch that contains them.

## Finding a commit

Start with [history.csv](history.csv). Each row gives the branch, row number, figure, position in the screenshot, short ID, full Git ID, author names, author timestamp, subject and commit link. Row numbers start at 1 on each branch. The displayed author is the label visible in GitHub, which can differ from the Git author name. A label alone does not establish account ownership.

Look up the figure in [screenshots.csv](screenshots.csv) for its JPEG filename, SHA-256, dimensions, row range and location in the supplied PDF. The PDF page and drawing position refer to that source file. [pages.csv](pages.csv) lists the branch tips, page ranges and source links. The 14 branch URLs come from the report. The four later-page links were reconstructed from the recorded tips and offsets because the screenshots omit the address bar. Those links are unverified and live branch histories can change. Each page also has a link to its first commit by full ID.

## Recovery and checks

The JPEGs were recovered from pages 13–35 of the supplied PDF in drawing order using pypdf. Decoding only the ASCII85 wrapper preserved the embedded JPEG bytes without recompression. Each file matches its PDF stream and the corresponding Markdown caption. No separate pre-PDF image files were available for comparison.

All 14 remote-tracking tips matched the recorded prefixes. Git log order at those tips matched every caption range. A visual reading of each distinct seven-character ID supplied reference samples for matching repeated IDs in the screenshots. All 392 displayed IDs matched their Git rows, and each short ID identified one full ID within these histories. Author labels were checked against screenshot samples. The indexes were rebuilt from this evidence.

The supplied source files have the following SHA-256 digests.

| Source | SHA-256 |
| --- | --- |
| Course-Final-Report.pdf | `d17a9c6a23f170d40946cfec34f01c1eb038179024d6bc4f7a0c0f5fc99c5eb3` |
| course-final-report.md | `ee55d4f444683ce8334b2fff1b0024e3233d53b8c9630744f2a21971b7a48efa` |
