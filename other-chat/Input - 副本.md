请帮我写一个私人的投票、问卷调查项目叫做 Aletheia （ἀλήθεια 意为“真理”“不隐藏的状态”。问卷的目的是获取真实数据，这个名字暗示“让真相显现”）

先看完整个opencode文件夹及子文件夹 里面有要求文档

后端使用Node.js+SQLite+必要库来写，
前端分开：
 投票页面使用原生html+gsap(已经下好了在./opencode)+./opencode/google_sans_flex.woff（快速 加载快 产物<150kb(我服务器在香港速度慢 因此前端在vercel上pages服务)）
 后台分开写  使用.\opencode\admin\UI.md的要求 利用Shadcn的强大能力实现美观UI 完整的统计 更好的操作。

这是一个私人投票 意味着仅有我可以创建新的投票、问卷调查 仅有我或者指定的临时密码(临时账户 且只开放某一次的数据 没有新建投票权)可以看后台

服务器一定要检测客户端每条信息 避免出现漏洞 也避免客户端刷票、多次投票、攻击服务器 同时保证稳定性 有时调查、投票涉及上千上万人

普通投票者的web界面要轻量 且保证客户端安全 要求客户端投票界面可以和服务器分开部署 客户端投票界面允许部署到任意pages平台托管 服务器留好接口 记得一般是手机用户 而且校园网可能会阻止部分cdn
投票着客户端要求做题提交前先要有爬虫验证 你设计个巧妙办法杜绝机器人或者刷题的验证 没有通过验证服务器客户端双重不认


管理员界面和服务器端一起在正常服务器跑 我不一定公开 大概率是我ssh反代连接 仅有我能看

每次管理员界面发布问卷调查或者问卷，
选择截止时间、最大份数等结束情况，然后即可设置引导语等内容，之后设置问题
问题可以多选、单选、选做几种，
然后题型可以 单选、多选、填空、问答题、等常见的

结构

├─admin-web 管理员页面
├─opencode 提示词和给你的问卷
│  └─admin 管理员文档
│      └─public 
│          └─resources
├─other-chat 你不管 这是我的草稿 和你无关
├─Server 服务器端
├─web 投票端源代码
└─web-dist 客户端加密代码(做完之后我手动加密并上传到pages平台)



我要求投票和调查整个html这种风格(临时随便写的demo  内容无关 你只看按钮风格和配色，帮我把背景设成小格子样式)

<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Duolingo Style UI Demo</title>
  <style>
    :root {
      --duo-blue: #1cb0f6;
      --duo-blue-dark: #1899d6;
      --duo-blue-shadow: #1077a8;
      
      --duo-green: #58cc02;
      --duo-green-dark: #46a302;
      --duo-green-shadow: #3b8602;

      --duo-gray: #e5e5e5;
      --duo-gray-dark: #afafaf;
      --duo-gray-shadow: #cccccc;
      
      --text-dark: #3c3c3c;
      --text-gray: #777777;
      --bg-color: #ffffff;
    }

    * {
      box-sizing: border-box;
      font-family: "Nunito", "Helvetica Neue", Arial, "PingFang SC", "Microsoft YaHei", sans-serif;
      user-select: none;
    }

    body {
      background-color: #f7f7f7;
      display: flex;
      justify-content: center;
      align-items: center;
      min-height: 100vh;
      margin: 0;
      color: var(--text-dark);
    }

    .container {
      background: var(--bg-color);
      padding: 40px;
      border-radius: 24px;
      border: 2px solid var(--duo-gray);
      width: 420px;
      display: flex;
      flex-direction: column;
      gap: 28px;
    }

    h2 {
      margin: 0 0 10px 0;
      font-size: 20px;
      color: var(--text-dark);
    }

    .section {
      display: flex;
      flex-direction: column;
      gap: 12px;
    }

    /* ================= 按钮样式 ================= */
    .duo-btn {
      position: relative;
      display: inline-flex;
      justify-content: center;
      align-items: center;
      padding: 14px 24px;
      font-size: 16px;
      font-weight: 800;
      letter-spacing: 0.8px;
      border-radius: 16px;
      border: none;
      cursor: pointer;
      outline: none;
      transition: all 0.08s ease;
      text-transform: uppercase;
      width: 100%;
    }

    /* 主按钮 - 蓝色 (仿破解谜题按钮) */
    .duo-btn-primary {
      background-color: var(--duo-blue);
      color: #ffffff;
      box-shadow: 0 4px 0 var(--duo-blue-dark);
    }
    .duo-btn-primary:hover {
      background-color: #25b8ff;
    }
    .duo-btn-primary:active {
      transform: translateY(4px);
      box-shadow: 0 0 0 var(--duo-blue-dark);
    }

    /* 成功按钮 - 绿色 (多邻国经典绿) */
    .duo-btn-green {
      background-color: var(--duo-green);
      color: #ffffff;
      box-shadow: 0 4px 0 var(--duo-green-dark);
    }
    .duo-btn-green:active {
      transform: translateY(4px);
      box-shadow: 0 0 0 var(--duo-green-dark);
    }

    /* 次要按钮 - 灰色 */
    .duo-btn-secondary {
      background-color: #ffffff;
      color: var(--duo-blue);
      border: 2px solid var(--duo-gray);
      box-shadow: 0 4px 0 var(--duo-gray);
    }
    .duo-btn-secondary:active {
      transform: translateY(4px);
      box-shadow: 0 0 0 var(--duo-gray);
    }

    /* ================= 多选框样式 ================= */
    .checkbox-group {
      display: flex;
      flex-direction: column;
      gap: 12px;
    }

    .duo-checkbox-label {
      display: flex;
      align-items: center;
      gap: 12px;
      cursor: pointer;
      font-weight: 700;
      font-size: 16px;
      color: var(--text-dark);
    }

    .duo-checkbox-input {
      display: none;
    }

    .duo-checkbox-box {
      width: 28px;
      height: 28px;
      border-radius: 8px;
      border: 2px solid var(--duo-gray-dark);
      background-color: #fff;
      box-shadow: 0 3px 0 var(--duo-gray-dark);
      display: flex;
      justify-content: center;
      align-items: center;
      transition: all 0.1s ease;
      position: relative;
    }

    /* 勾选图标 (纯CSS绘制) */
    .duo-checkbox-box::after {
      content: "";
      width: 12px;
      height: 6px;
      border-left: 3px solid #fff;
      border-bottom: 3px solid #fff;
      transform: rotate(-45deg) scale(0);
      transition: transform 0.15s cubic-bezier(0.34, 1.56, 0.64, 1);
      margin-top: -2px;
    }

    /* 悬停效果 */
    .duo-checkbox-label:hover .duo-checkbox-box {
      border-color: var(--duo-blue);
      box-shadow: 0 3px 0 var(--duo-blue-dark);
    }

    /* 点击按下效果 */
    .duo-checkbox-label:active .duo-checkbox-box {
      transform: translateY(3px);
      box-shadow: 0 0 0 var(--duo-blue-dark);
    }

    /* 选中状态 */
    .duo-checkbox-input:checked + .duo-checkbox-box {
      background-color: var(--duo-blue);
      border-color: var(--duo-blue);
      box-shadow: 0 3px 0 var(--duo-blue-dark);
    }

    .duo-checkbox-input:checked + .duo-checkbox-box::after {
      transform: rotate(-45deg) scale(1);
    }

    /* ================= 输入框样式 ================= */
    .duo-input {
      width: 100%;
      padding: 14px 16px;
      font-size: 16px;
      font-weight: 600;
      color: var(--text-dark);
      background-color: #f7f7f7;
      border: 2px solid var(--duo-gray);
      border-radius: 14px;
      outline: none;
      transition: all 0.15s ease;
      box-shadow: inset 0 2px 0 rgba(0, 0, 0, 0.03);
    }

    .duo-input::placeholder {
      color: #afafaf;
      font-weight: 600;
    }

    /* 输入框点击/聚焦动画 */
    .duo-input:focus {
      background-color: #ffffff;
      border-color: var(--duo-blue);
      box-shadow: 0 3px 0 var(--duo-blue-dark);
      transform: translateY(-1px);
    }
  </style>
</head>
<body>

  <div class="container">
    <!-- 按钮区域 -->
    <div class="section">
      <h2>按钮 (Buttons)</h2>
      <button class="duo-btn duo-btn-primary">破解谜题 1000 ELO分</button>
      <button class="duo-btn duo-btn-green">继续学习</button>
      <button class="duo-btn duo-btn-secondary">稍后再说</button>
    </div>

    <!-- 多选框区域 -->
    <div class="section">
      <h2>多选框 (Checkboxes)</h2>
      <div class="checkbox-group">
        <label class="duo-checkbox-label">
          <input type="checkbox" class="duo-checkbox-input" checked>
          <span class="duo-checkbox-box"></span>
          每日目标：完成 1 节课
        </label>

        <label class="duo-checkbox-label">
          <input type="checkbox" class="duo-checkbox-input">
          <span class="duo-checkbox-box"></span>
          开启连胜提醒
        </label>

        <label class="duo-checkbox-label">
          <input type="checkbox" class="duo-checkbox-input">
          <span class="duo-checkbox-box"></span>
          加入好友排行榜
        </label>
      </div>
    </div>

    <!-- 输入框区域 -->
    <div class="section">
      <h2>输入框 (Input)</h2>
      <input type="text" class="duo-input" placeholder="请输入你的用户名...">
    </div>
  </div>

</body>
</html>