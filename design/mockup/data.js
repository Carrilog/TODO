// 示例数据。due 为相对今天的天数：负数 = 逾期，null = 未设置。
window.MOCK = {
  quads: [
    { id: 'q2', name: '重要 · 不紧急', action: '安排计划', hint: '拖到这里的事，留给时间而不是压力。' },
    { id: 'q1', name: '重要 · 紧急', action: '立即去做', hint: '只放今天必须完成的事。' },
    { id: 'q4', name: '不重要 · 不紧急', action: '少做或不做', hint: '拖到这里的事，可以安心放下。' },
    { id: 'q3', name: '不重要 · 紧急', action: '委托他人', hint: '谁来做了不重要，按时完成才重要。' },
  ],
  tasks: [
    { id: 't1', q: 'q2', title: '写 Q4 季度复盘', due: 3 },
    { id: 't2', q: 'q2', title: '读完《纳瓦尔宝典》第 3 章', due: null },
    { id: 't3', q: 'q2', title: '规划明年一月的个人项目', due: 8 },
    { id: 't4', q: 'q1', title: '续费服务器', due: -2, note: '阿里云到期前一周续费有折扣，记得先领券。' },
    { id: 't5', q: 'q1', title: '今天提交报销单', due: 0, note: '发票在抽屉第二层，打车票别漏了。' },
    { id: 't6', q: 'q1', title: '回复法务的合同修改意见', due: 1, note: '重点看第 3 条和第 7 条，其余可以接受。' },
    { id: 't7', q: 'q3', title: '预约周四的会议室', due: null },
    { id: 't8', q: 'q3', title: '帮同事看 PR #482', due: null },
    { id: 't9', q: 'q3', title: '订去上海的火车票', due: 2 },
  ],
  sampleBody: `
    <p>把今年做过的四个项目放在一起看一遍，<strong>找出可以复用的模式</strong>，也要诚实面对被拖延的事。</p>
    <h3>要回答的问题</h3>
    <ul>
      <li>哪些决定让项目变简单了？</li>
      <li>哪些事拖了三次以上，为什么？</li>
      <li>明年要停止做什么？</li>
    </ul>
    <h3>数据来源</h3>
    <p>从周报里汇总每个项目的状态：</p>
    <pre><code>SELECT project, status, weeks_active
FROM weekly_reports
WHERE year = 2026;</code></pre>
    <p>复盘文档放在 <code>notes/review/2026-q4.md</code>。</p>`,
};
