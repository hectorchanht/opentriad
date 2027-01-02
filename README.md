# OpenTriad

**[繁體中文](README.md) | [English](README.en.md)**

OpenTriad — 打開有組織罪案的封閉世界：一個保存檔案庫，兼文化史解說。事實與虛構，一律標明。

線上版：https://opentriad.dawnstudio.app/

檔案庫已開。香港章以[洪門起源](https://opentriad.dawnstudio.app/hung-mun)開篇，傳說與檔案並列；續有[三合會之名與來港之路](https://opentriad.dawnstudio.app/hong-kong-names)、[三合會職級與數字](https://opentriad.dawnstudio.app/ranks)、[洪門三十六誓](https://opentriad.dawnstudio.app/oaths)、[關公與木楊城](https://opentriad.dawnstudio.app/guan-yu)、[江湖四詞](https://opentriad.dawnstudio.app/words)、[社團年份考](https://opentriad.dawnstudio.app/societies)、[《古惑仔》之借用與虛構](https://opentriad.dawnstudio.app/young-and-dangerous)、[講數，桌上與門外](https://opentriad.dawnstudio.app/kong-so)、[臥底，電影與紀錄](https://opentriad.dawnstudio.app/undercover)，以及[茶陣，由誰寫下](https://opentriad.dawnstudio.app/tea-signals)。[韓國：組織暴力輩](https://opentriad.dawnstudio.app/korea)、[越南：平川部隊](https://opentriad.dawnstudio.app/vietnam)、[澳洲：華人會社與本地黑幫](https://opentriad.dawnstudio.app/australia)、[英國：賽馬場幫派、Kray 兄弟與 Richardson 兄弟](https://opentriad.dawnstudio.app/britain)、[加拿大：華人會社](https://opentriad.dawnstudio.app/canada)、[俄羅斯：律賊](https://opentriad.dawnstudio.app/russia)、[巴爾幹：歌中 hajduk，庭上幫派](https://opentriad.dawnstudio.app/balkans)、[墨西哥與哥倫比亞：歌謠與案卷](https://opentriad.dawnstudio.app/mexico-colombia)、[印度：孟買紗廠、案卷與銀幕](https://opentriad.dawnstudio.app/india)、[菲律賓：獄中幫派、悍匪與案卷](https://opentriad.dawnstudio.app/philippines)與[巴西：監獄、PCC 與五月母親](https://opentriad.dawnstudio.app/brazil)出自待發掘清單。意大利章以[三個西班牙騎士之傳說](https://opentriad.dawnstudio.app/italy)開篇，續有[camorra，從警隊帽章到一場存疑之審判](https://opentriad.dawnstudio.app/camorra)、[mafia 是否生於檸檬園？](https://opentriad.dawnstudio.app/sicily-lemons)與[卡拉布里亞最早之審訊](https://opentriad.dawnstudio.app/calabria-trials)；日本章以[博徒、香具師與一手輸牌](https://opentriad.dawnstudio.app/japan)開篇，續有[《無仁義之戰》，電影與紀錄](https://opentriad.dawnstudio.app/battles-without-honor)、[斷指，傳說與紀錄](https://opentriad.dawnstudio.app/yubitsume)、[神戶碼頭與門前之人](https://opentriad.dawnstudio.app/kobe-docks)、[親分與子分，無血緣之父子](https://opentriad.dawnstudio.app/oyabun-kobun)與[銀幕與遊戲中之極道，誰看、誰罵、誰付錢](https://opentriad.dawnstudio.app/yakuza-screen)；美國章以[一夜四十命，誰曾點算](https://opentriad.dawnstudio.app/america)開篇，續有[《教父》，證詞、虛構與模仿](https://opentriad.dawnstudio.app/godfather)、[委員會案，一部法律與一個裁決](https://opentriad.dawnstudio.app/commission-trial)、[五大家族，三名講述者與一個年份](https://opentriad.dawnstudio.app/five-families)與[Valachi 所知與所聞](https://opentriad.dawnstudio.app/valachi)。各章餘下卡片及其餘創始章節已有草稿，尚未發表。

靜態網站。使用匿名分析（PostHog，不設 cookie），尊重瀏覽器之 Do Not Track 設定。

## 開發

- 卡片、來源、標籤與待發掘清單，均只寫在 `cards.json`；頁面上所有數目由它計算。
- 新增卡片：在 `cards.json` 加入卡片並填上 `chapter`；若屬待發掘清單，於該項填上 `card`；為它製作 1200×630 之 `og-<slug>.png`；把頁面加入 `dawn-chrome.json`；然後執行 `node scripts/build.mjs`、`node scripts/dawn-chrome.mjs sync` 及共用工具 `dawn-publish.mjs sync .`。
- 每項陳述須附一個標籤及至少一個來源。只記歷史與文化，不寫入會或行事方法。
- 測試：`node --test tests/*.test.mjs`。推送至 `main` 即部署。
- 部署後：`node scripts/check-live.mjs` 逐檔比對線上版與本地 checkout，有差異即以 exit 1 結束。
