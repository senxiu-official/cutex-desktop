// Reviewed UI terminology after OpenCC conversion. Applied only to prose: placeholders,
// code spans, links, paths and ASCII product/API names are protected by the generator.
// Keep regional wording here, rather than editing generated catalogs.
export const reviewed = {
  // zh-Hant-CN keeps mainland terms (設置, 文件, 加載): fix only OpenCC cn→t character choices here.
  CN: {
    phrases: [
      // Modern forms used in every region: 核對 / 審核, 才, 個.
      ["覈", "核"], ["纔", "才"], ["箇", "個"],
      // 账号 (the renamed Profile, owner 2026-12-15: 繁体用「帳號」) in every region.
      ["賬號", "帳號"],
      // 发 split from its word becomes 髮 (hair) or 后 (queen): 中斷發往, 包括發生, {n} 天後.
      ["髮", "發"], ["天后", "天後"],
      ["菸灰", "煙灰"], ["回復", "回覆"],
      // Merge into (并进), not side by side.
      ["並進", "併進"], ["會合並顯示", "會合併顯示"],
      // 回合 + 并 (turn and …): 中斷當前回合並暫停.
      ["回合併", "回合並"],
      ["發布", "發佈"], ["布局", "佈局"],
    ],
    patterns: [
      // OpenCC reads 并发送 as 併 (merge); in 打断并发送 / 创建并发送 it is 並 (and). 合併 stays.
      // Also 并为 (and … as) and 并发 (concurrent: 並發數).
      ["(?<!合)併(?=發|傳送|爲)", "並"],
      ["隻(?=影響|有|能|讀|在|對|會|允許|需|用|顯示|保留|接受)", "只"],
      // 复制 after a split: 上覆制 / 不復制 / 被複制.
      ["[覆復複]制", "複製"],
      // 里 left unconverted after a space or a split word (窗格里, 高級 里).
      ["(?<![公英千海鄰])里(?!程)", "裏"],
      // Weeks: {n} 周, 4 周, 周額度, 按周. 周圍 / 四周 stay.
      // Prose is converted between placeholders, so "{n} 周" reaches here as " 周".
      ["(?<=^ ?|\\d ?)周", "週"], ["周(?=額度)", "週"], ["按周", "按週"],
    ],
    keys: {},
  },
  TW: {
    // Convert reload before OpenCC's ambiguous 重載→過載 mapping. Real 过载 stays 過載.
    sourcePhrases: [["重载", "重新加载"]],
    phrases: [
      ["配置檔案", "設定檔"], ["配置", "設定"],
      ["標籤頁", "分頁"], ["頁籤", "分頁"],
      ["賬號", "帳號"], ["賬戶", "帳戶"],
      // OpenCC twp distinguishes 程序 (process) from 程式 (program).
      ["程序", "行程"], ["文字框", "文字方塊"],
      ["日誌", "記錄"], ["文本", "文字"],
      ["網絡卡", "網路卡"], ["攝像頭", "攝影機"], ["全屏", "全螢幕"],
      ["許可權", "權限"], ["賬本", "帳本"],
    ],
    patterns: [
      // OpenCC reads 并发送 as 併 (merge); in 打断并发送 / 创建并发送 it is 並 (and). 合併 stays.
      ["(?<!合)併(?=發送|傳送)", "並"],
      ["終端(?!機)", "終端機"],
      ["桌面應用(?!程式)", "桌面應用程式"],
      ["應用外殼", "應用程式外殼"],
      // Apply is a verb here. Never replace 應用 globally: 應用程式 is a noun.
      ["應用(?=設定|變更|更改|更新|修改|選擇|此|這|到|於|後|前|時|中|成功|失敗|完成|結果)", "套用"],
      ["(?<=重載時|啟動時|重新啟動時|重啟時)應用", "套用"],
      ["(?<=時|已)應用", "套用"],
      ["應用(?=專用密碼|內|介面|重啟|會|可能|附帶|即|另成)", "應用程式"],
      ["隻(?=影響|有|能|讀|在|對|會|允許|需|用|顯示|保留|接受)", "只"],
    ],
    keys: {
      "settings.group.app": "應用程式",
      "projects.root.apply": "套用",
      "project-view.stream.includeOwnerTurns": "包含我發起的回合",
      "project-view.stream.emptyAutonomous": "目前沒有其他動態。可在「回合」中包含你發起的回合。",
      "tray.seg.apps": "應用程式",
      "shortcuts.conflict.composer": "輸入框和文字方塊要用這個按鍵（傳送、換行、編輯）。",
      "shortcuts.conflict.reserved": "這是系統保留的按鍵，應用程式收不到或會誤觸。",
      "turnError.refreshTokenReused": "並行更新衝突；下一則訊息會自動重試",
      "searchX.moreOnPage": "在訊息搜尋頁按傳送方、類型、時間篩選",
      // 清理的項目 are entries to clean, not 專案 (projects), which twp makes of every 项目.
      "storage.cleanup.empty": "沒有符合條件的項目。",
      "storage.cleanup.partialEmpty": "本次已檢查的項目中，沒有符合條件的項目。",
      "storage.cleanup.partialNotice": "本次只檢查了一部分項目，下面的數量和空間只算已檢查的部分。",
      "storage.cleanup.nativeNoneMore": "請繼續檢查其餘項目。",
      "storage.cleanup.pageNotice": "第 {n} 批：項目較多，這次只列出了一部分，下面的數量和空間只算這一批。",
      "storage.cleanup.pageRestEligible": "能清理的排在前面。刪除這一批後再左鍵點選「預覽清理」，會接著列出剩下能清理的項目；也可以先繼續檢查下一批。",
      "storage.cleanup.pageRestListed": "能清理的已經全部列出，後面的項目都不能清理，只能檢視。",
      "storage.cleanup.pageViewRest": "檢視其餘項目",
    },
  },
  HK: {
    phrases: [
      ["用户", "用戶"], ["賬號", "帳號"], ["賬戶", "帳戶"],
      ["設置", "設定"], ["登錄", "登入"],
      ["應用程序", "應用程式"],
    ],
    patterns: [
      // OpenCC reads 并发送 as 併 (merge); in 打断并发送 / 创建并发送 it is 並 (and). 合併 stays.
      ["(?<!合)併(?=發送|傳送)", "並"],
      ["應用(?=設定|變更|更改|更新|修改|選擇|此|這|到|於|後|前|時|中|成功|失敗|完成|結果)", "套用"],
      ["(?<=時|已)應用", "套用"],
      ["隻(?=影響|有|能|讀|在|對|會|允許|需|用|顯示|保留|接受)", "只"],
    ],
    keys: { "settings.group.app": "應用程式", "projects.root.apply": "套用" },
  },
  // Macau currently shares Hong Kong UI terminology. Add only reviewed differences.
  MO: { keys: {} },
};
