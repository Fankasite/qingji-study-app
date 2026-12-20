/**
 * 教科书级极简矢量图例库（纯 SVG，离线可用、手机高清、自适应深浅色模式）
 * 用于 InSAR、三维建模、数字摄影测量与无人机核心几何原理的图文精讲。
 */

export const DIAGRAMS = {
  insar_geometry: {
    caption: '图例：InSAR 干涉几何与垂直基线 B⊥ 示意',
    svg: `<svg viewBox="0 0 360 175" xmlns="http://www.w3.org/2000/svg" class="diagram-svg">
      <!-- 地面与高程目标 -->
      <line x1="20" y1="150" x2="340" y2="150" stroke="currentColor" stroke-opacity="0.35" stroke-width="1.5" stroke-dasharray="4 3"/>
      <path d="M210 150 L265 112 L320 150" fill="var(--primary-soft)" stroke="var(--primary)" stroke-width="1.8"/>
      <circle cx="265" cy="112" r="4" fill="var(--red)"/>
      <text x="274" y="114" font-size="11" fill="currentColor" font-weight="600">目标点 P (高程 h)</text>
      <line x1="265" y1="112" x2="265" y2="150" stroke="var(--red)" stroke-width="1.2" stroke-dasharray="3 2"/>
      <text x="270" y="138" font-size="10" fill="var(--red)">h</text>

      <!-- 卫星 S1 / S2 -->
      <rect x="44" y="26" width="22" height="12" rx="3" fill="var(--primary)"/>
      <text x="28" y="20" font-size="11" fill="var(--primary)" font-weight="700">主星 S1</text>
      <rect x="98" y="42" width="22" height="12" rx="3" fill="var(--green)"/>
      <text x="124" y="46" font-size="11" fill="var(--green)" font-weight="700">辅星 S2</text>

      <!-- 基线 B 与垂直基线 B⊥ -->
      <line x1="55" y1="32" x2="109" y2="48" stroke="var(--amber)" stroke-width="2.4"/>
      <text x="72" y="31" font-size="11" fill="var(--amber)" font-weight="700">空间基线 B</text>

      <!-- 视线 LOS R1 / R2 -->
      <line x1="55" y1="32" x2="265" y2="112" stroke="var(--primary)" stroke-width="1.6"/>
      <line x1="109" y1="48" x2="265" y2="112" stroke="var(--green)" stroke-width="1.6" stroke-dasharray="5 3"/>
      <text x="150" y="96" font-size="10.5" fill="var(--primary)">雷达视线 LOS (斜距 R1)</text>

      <!-- 垂直基线 B⊥ 投影 -->
      <line x1="109" y1="48" x2="98" y2="75" stroke="var(--red)" stroke-width="2"/>
      <text x="68" y="88" font-size="11" fill="var(--red)" font-weight="700">B⊥ (垂直基线)</text>
      <text x="22" y="168" font-size="10" fill="var(--text-sub)">关键结论：干涉相位差 Δφ ∝ (4π/λ)·ΔR，B⊥ 越大测高越敏感，但越易空间去相干。</text>
    </svg>`
  },

  insar_distortion: {
    caption: '图例：侧视雷达三大几何畸变（透视收缩 / 叠掩 / 阴影）',
    svg: `<svg viewBox="0 0 360 175" xmlns="http://www.w3.org/2000/svg" class="diagram-svg">
      <!-- 雷达位置 -->
      <rect x="26" y="18" width="26" height="14" rx="3" fill="var(--primary)"/>
      <text x="16" y="13" font-size="10.5" fill="var(--primary)" font-weight="700">侧视雷达</text>

      <!-- 地形：缓坡(收缩) + 陡坡(叠掩) + 背坡(阴影) -->
      <line x1="20" y1="145" x2="345" y2="145" stroke="currentColor" stroke-opacity="0.3" stroke-width="1.5"/>
      <!-- 左侧山(透视收缩) -->
      <path d="M85 145 L138 95 L168 145" fill="var(--primary-soft)" stroke="var(--primary)" stroke-width="1.6"/>
      <text x="102" y="138" font-size="10" fill="var(--primary)" font-weight="700">透视收缩</text>

      <!-- 右侧陡山(叠掩 + 阴影) -->
      <path d="M188 145 L210 66 L262 145" fill="var(--amber-soft)" stroke="var(--amber)" stroke-width="1.8"/>
      <circle cx="210" cy="66" r="3.5" fill="var(--red)"/>
      <text x="216" y="68" font-size="10" fill="var(--red)" font-weight="700">山顶先于山脚回波 → 叠掩</text>

      <!-- 雷达波束 -->
      <line x1="39" y1="25" x2="138" y2="95" stroke="var(--primary)" stroke-width="1.2" stroke-dasharray="4 3"/>
      <line x1="39" y1="25" x2="210" y2="66" stroke="var(--red)" stroke-width="1.4"/>
      <line x1="39" y1="25" x2="315" y2="145" stroke="var(--text-sub)" stroke-width="1.2" stroke-dasharray="3 3"/>

      <!-- 阴影区 -->
      <polygon points="210,66 315,145 262,145" fill="currentColor" fill-opacity="0.14"/>
      <text x="266" y="136" font-size="10.5" fill="currentColor" font-weight="700">阴影区(无回波)</text>
      <text x="16" y="166" font-size="9.2" fill="var(--text-sub)">斜坡倾角 α &gt; 入射角 θ 时山顶先回波产生叠掩；背坡被遮挡形成雷达阴影。</text>
    </svg>`
  },

  insar_wrap: {
    caption: '图例：包裹相位 [-π, π] 锯齿跳变 vs 相位解缠恢复连续绝对相位',
    svg: `<svg viewBox="0 0 360 168" xmlns="http://www.w3.org/2000/svg" class="diagram-svg">
      <!-- 坐标轴 -->
      <line x1="36" y1="135" x2="340" y2="135" stroke="currentColor" stroke-opacity="0.35" stroke-width="1.3"/>
      <line x1="36" y1="18" x2="36" y2="135" stroke="currentColor" stroke-opacity="0.35" stroke-width="1.3"/>
      <text x="8" y="34" font-size="10" fill="var(--primary)">绝对相位</text>
      <text x="10" y="96" font-size="10" fill="var(--amber)">+π</text>
      <text x="10" y="132" font-size="10" fill="var(--amber)">-π</text>

      <!-- 解缠后的真实连续曲线 -->
      <path d="M40 128 Q145 102 225 60 T330 22" fill="none" stroke="var(--primary)" stroke-width="2.4"/>
      <text x="215" y="34" font-size="11" fill="var(--primary)" font-weight="700">解缠后：连续绝对相位</text>

      <!-- 包裹相位锯齿波 -->
      <path d="M40 130 L110 92 L110 130 L180 92 L180 130 L250 92 L250 130 L320 92" fill="none" stroke="var(--amber)" stroke-width="2"/>
      <line x1="36" y1="92" x2="335" y2="92" stroke="var(--amber)" stroke-opacity="0.4" stroke-dasharray="3 3"/>
      <text x="130" y="122" font-size="10.5" fill="var(--amber)" font-weight="700">观测包裹相位（限制在 -π ~ +π）</text>
      <text x="36" y="156" font-size="10" fill="var(--text-sub)">每跨过 2π 发生一次跳变；相位解缠就是补回丢失的 2kπ 整周数。</text>
    </svg>`
  },

  photogrammetry_collinear: {
    caption: '图例：摄影测量「三点共线」与内外方位元素几何示意',
    svg: `<svg viewBox="0 0 360 175" xmlns="http://www.w3.org/2000/svg" class="diagram-svg">
      <!-- 摄影中心 S -->
      <circle cx="170" cy="24" r="5" fill="var(--red)"/>
      <text x="180" y="27" font-size="11" fill="var(--red)" font-weight="700">摄影中心 S (Xs, Ys, Zs)</text>

      <!-- 像片平面 -->
      <polygon points="95,68 255,58 272,82 112,92" fill="var(--primary-soft)" stroke="var(--primary)" stroke-width="1.6"/>
      <text x="274" y="76" font-size="10.5" fill="var(--primary)" font-weight="700">像片平面</text>
      <!-- 主距 f -->
      <line x1="170" y1="24" x2="178" y2="75" stroke="currentColor" stroke-dasharray="3 2" stroke-width="1.2"/>
      <text x="182" y="53" font-size="10.5" fill="currentColor">主距 f</text>
      <circle cx="178" cy="75" r="2.5" fill="currentColor"/>
      <text x="184" y="81" font-size="9.5" fill="var(--text-sub)">像主点 o(x0,y0)</text>

      <!-- 地面平面 -->
      <polygon points="35,148 315,138 338,158 55,168" fill="var(--green-soft)" stroke="var(--green)" stroke-width="1.4"/>
      <text x="262" y="153" font-size="10.5" fill="var(--green)" font-weight="700">地面物方空间</text>

      <!-- 共线光线 S -> a -> A -->
      <line x1="170" y1="24" x2="108" y2="152" stroke="var(--amber)" stroke-width="2"/>
      <circle cx="144" cy="78" r="4" fill="var(--amber)"/>
      <text x="115" y="78" font-size="10.5" fill="var(--amber)" font-weight="700">像点 a(x,y)</text>
      <circle cx="108" cy="152" r="4.5" fill="var(--green)"/>
      <text x="117" y="156" font-size="10.5" fill="var(--green)" font-weight="700">地面点 A(X,Y,Z)</text>

      <text x="18" y="122" font-size="10" fill="var(--text-sub)">内方位元素(3个): x0, y0, f</text>
      <text x="18" y="135" font-size="10" fill="var(--text-sub)">外方位元素(6个): Xs,Ys,Zs,φ,ω,κ</text>
    </svg>`
  },

  uav_overlap: {
    caption: '图例：无人机航测「航向重叠度 (≥80%)」与「旁向重叠度 (≥70%)」',
    svg: `<svg viewBox="0 0 360 175" xmlns="http://www.w3.org/2000/svg" class="diagram-svg">
      <!-- 航带 1 飞行箭头 -->
      <line x1="30" y1="45" x2="320" y2="45" stroke="var(--primary)" stroke-width="1.5" stroke-dasharray="5 3"/>
      <text x="260" y="38" font-size="10.5" fill="var(--primary)" font-weight="700">航带 1 飞行方向 →</text>

      <!-- 航带 1 两张重叠像片 -->
      <rect x="42" y="24" width="110" height="66" rx="4" fill="var(--primary-soft)" stroke="var(--primary)" stroke-width="1.6"/>
      <rect x="92" y="24" width="110" height="66" rx="4" fill="var(--primary-soft)" stroke="var(--primary)" stroke-width="1.6"/>
      <!-- 航向重叠高亮 -->
      <rect x="92" y="24" width="60" height="66" fill="var(--primary)" fill-opacity="0.22"/>
      <text x="96" y="61" font-size="10.5" fill="var(--primary)" font-weight="700">航向重叠区</text>

      <!-- 航带 2 两张像片 -->
      <rect x="42" y="68" width="110" height="66" rx="4" fill="var(--green-soft)" stroke="var(--green)" stroke-width="1.6"/>
      <rect x="92" y="68" width="110" height="66" rx="4" fill="var(--green-soft)" stroke="var(--green)" stroke-width="1.6"/>
      <!-- 旁向重叠高亮 -->
      <rect x="42" y="68" width="50" height="22" fill="var(--amber)" fill-opacity="0.38"/>
      <text x="214" y="83" font-size="10.5" fill="var(--amber)" font-weight="700">← 旁向重叠（航带间）</text>
      <text x="214" y="108" font-size="10.5" fill="var(--green)" font-weight="700">← 航带 2 返航方向</text>

      <text x="24" y="158" font-size="10" fill="var(--text-sub)">记忆口诀：同一条航带前后相叠叫「航向」，相邻两条航带左右相叠叫「旁向」。</text>
    </svg>`
  },

  modeling_pipeline: {
    caption: '图例：实景三维重建主线（SfM→MVS→Mesh→LOD）与 DOM / TDOM 投影对比',
    svg: `<svg viewBox="0 0 360 175" xmlns="http://www.w3.org/2000/svg" class="diagram-svg">
      <!-- 上半部分：四步流程 -->
      <rect x="12" y="16" width="72" height="36" rx="7" fill="var(--primary-soft)" stroke="var(--primary)" stroke-width="1.4"/>
      <text x="48" y="33" text-anchor="middle" font-size="10.5" fill="var(--primary)" font-weight="700">SfM 空三</text>
      <text x="48" y="46" text-anchor="middle" font-size="9" fill="var(--text-sub)">位姿+稀疏点</text>

      <text x="92" y="38" text-anchor="middle" font-size="12" fill="var(--text-sub)">→</text>

      <rect x="100" y="16" width="74" height="36" rx="7" fill="var(--primary-soft)" stroke="var(--primary)" stroke-width="1.4"/>
      <text x="137" y="33" text-anchor="middle" font-size="10.5" fill="var(--primary)" font-weight="700">MVS 匹配</text>
      <text x="137" y="46" text-anchor="middle" font-size="9" fill="var(--text-sub)">高密度点云</text>

      <text x="182" y="38" text-anchor="middle" font-size="12" fill="var(--text-sub)">→</text>

      <rect x="190" y="16" width="74" height="36" rx="7" fill="var(--green-soft)" stroke="var(--green)" stroke-width="1.4"/>
      <text x="227" y="33" text-anchor="middle" font-size="10.5" fill="var(--green)" font-weight="700">表面重构</text>
      <text x="227" y="46" text-anchor="middle" font-size="9" fill="var(--text-sub)">Mesh+QEM</text>

      <text x="272" y="38" text-anchor="middle" font-size="12" fill="var(--text-sub)">→</text>

      <rect x="280" y="16" width="70" height="36" rx="7" fill="var(--amber-soft)" stroke="var(--amber)" stroke-width="1.4"/>
      <text x="315" y="33" text-anchor="middle" font-size="10.5" fill="var(--amber)" font-weight="700">纹理/LOD</text>
      <text x="315" y="46" text-anchor="middle" font-size="9" fill="var(--text-sub)">3D Tiles</text>

      <!-- 下半部分：DOM vs TDOM 对比 -->
      <line x1="16" y1="68" x2="344" y2="68" stroke="currentColor" stroke-opacity="0.15"/>
      <!-- 传统 DOM -->
      <rect x="20" y="80" width="150" height="78" rx="8" fill="var(--surface-soft)"/>
      <text x="95" y="96" text-anchor="middle" font-size="10.5" fill="var(--red)" font-weight="700">传统 DOM (基于 DEM)</text>
      <polygon points="56,144 82,144 96,108 70,108" fill="var(--red-soft)" stroke="var(--red)" stroke-width="1.5"/>
      <text x="128" y="126" text-anchor="middle" font-size="9.5" fill="var(--text-sub)">高楼倾斜</text>
      <text x="128" y="140" text-anchor="middle" font-size="9.5" fill="var(--text-sub)">存在投影差</text>

      <!-- 真正射 TDOM -->
      <rect x="190" y="80" width="150" height="78" rx="8" fill="var(--surface-soft)"/>
      <text x="265" y="96" text-anchor="middle" font-size="10.5" fill="var(--green)" font-weight="700">真正射 TDOM (基于 DSM)</text>
      <rect x="220" y="108" width="28" height="36" fill="var(--green-soft)" stroke="var(--green)" stroke-width="1.5"/>
      <text x="296" y="126" text-anchor="middle" font-size="9.5" fill="var(--text-sub)">建筑垂直归位</text>
      <text x="296" y="140" text-anchor="middle" font-size="9.5" fill="var(--text-sub)">多视补偿遮蔽</text>
    </svg>`
  }
};
