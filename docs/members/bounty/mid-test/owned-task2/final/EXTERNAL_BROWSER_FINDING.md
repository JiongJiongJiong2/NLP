Independent Chrome observation for Task 2, before release

Using records created by the original booking API, both date ranges return correct labels and values. However, every nonzero .bar-fill has getBoundingClientRect().width === 0. The empty inline span ignores its percentage width and height, so the chart tracks appear empty. Please fix the bar styling in public/index.html and have QA verify the delivered CSS makes positive widths visible. This is external tester feedback, not a team QA receipt.
