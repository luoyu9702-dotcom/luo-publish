# 用 Obsidian 写周报

## 给每天的笔记留个位置

每周五，给自己留十分钟。用三步把零散的笔记，整理成一篇能分享的周报。

把日记放进「每日笔记」文件夹，文件名用年-月-日。下一页的查询需要先启用 Dataview。

## 先找到本周的笔记

```dataview
LIST
FROM "每日笔记"
WHERE file.day >=
    date(today) - dur(6 days)
SORT file.day DESC
```

## 最后，写下一个决定

- 这周做对了什么？
- 哪一步花了最多时间？
- 下周想试一个什么改变？

#Obsidian #工作流
