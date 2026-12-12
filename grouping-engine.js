/**
 * 萬用教室分組座位生成器：空間平衡分群與就近圍桌排位演算法
 * 掛載於全域 window.GroupingEngine，同時支援 CommonJS / Node.js 測試。
 */
(function (global) {
  'use strict';

  var GROUP_PALETTE = [
    { id: 1, color: '#0D9488', softBg: '#F0FDFA' },
    { id: 2, color: '#EA580C', softBg: '#FFF7ED' },
    { id: 3, color: '#2563EB', softBg: '#EFF6FF' },
    { id: 4, color: '#7C3AED', softBg: '#F5F3FF' },
    { id: 5, color: '#E11D48', softBg: '#FFF1F2' },
    { id: 6, color: '#059669', softBg: '#ECFDF5' },
    { id: 7, color: '#D97706', softBg: '#FFFBEB' },
    { id: 8, color: '#0284C7', softBg: '#F0F9FF' },
    { id: 9, color: '#9333EA', softBg: '#FAF5FF' },
    { id: 10, color: '#DB2777', softBg: '#FDF2F8' },
    { id: 11, color: '#4F46E5', softBg: '#EEF2FF' },
    { id: 12, color: '#65A30D', softBg: '#F7FEE7' }
  ];

  function clamp(val, min, max) {
    return Math.max(min, Math.min(max, val));
  }

  function distSq(ax, ay, bx, by) {
    var dx = ax - bx;
    var dy = ay - by;
    return dx * dx + dy * dy;
  }

  /**
   * 依總座位數決定課桌百分比寬高，兼顧不同人數班級之可視性與防重疊。
   */
  function computeDeskMetrics(seatCount) {
    if (seatCount <= 20) {
      return { deskW: 8.8, deskH: 11.0 };
    }
    if (seatCount <= 30) {
      return { deskW: 8.0, deskH: 10.0 };
    }
    if (seatCount <= 42) {
      return { deskW: 7.0, deskH: 8.8 };
    }
    return { deskW: 6.2, deskH: 7.8 };
  }

  /**
   * 產生 rows x cols 均勻分布於 [14..86]% 的初始座位。
   */
  function generateGridSeats(rows, cols) {
    var rCount = clamp(Math.round(rows) || 5, 1, 10);
    var cCount = clamp(Math.round(cols) || 5, 1, 10);
    var seats = [];
    var r, c, x, y;

    for (r = 1; r <= rCount; r += 1) {
      y = rCount === 1 ? 50 : 14 + ((r - 1) / (rCount - 1)) * 72;
      for (c = 1; c <= cCount; c += 1) {
        x = cCount === 1 ? 50 : 14 + ((c - 1) / (cCount - 1)) * 72;
        seats.push({
          id: 'S_' + r + '_' + c + '_' + seats.length,
          label: r + '-' + c,
          group: 1,
          orig: {
            x: Math.round(x * 10) / 10,
            y: Math.round(y * 10) / 10,
            rot: 0
          },
          grouped: {
            x: Math.round(x * 10) / 10,
            y: Math.round(y * 10) / 10,
            rot: 0
          }
        });
      }
    }
    return seats;
  }

  /**
   * 依 Y 由前到後、X 由左到右自動重編座位座標標籤（如 1-1, 1-2 ...）。
   */
  function relabelSeatsByPosition(seats) {
    if (!Array.isArray(seats) || seats.length === 0) {
      return [];
    }
    var indexed = seats.map(function (s, idx) {
      return { idx: idx, x: s.orig.x, y: s.orig.y };
    });
    indexed.sort(function (a, b) {
      return a.y - b.y;
    });

    // 以相鄰 Y 差距 > 9% 作為換排依據
    var rows = [];
    var currentRow = [indexed[0]];
    var rowAnchorY = indexed[0].y;
    var i;

    for (i = 1; i < indexed.length; i += 1) {
      if (indexed[i].y - rowAnchorY > 9) {
        rows.push(currentRow);
        currentRow = [indexed[i]];
        rowAnchorY = indexed[i].y;
      } else {
        currentRow.push(indexed[i]);
        // 滾動平均更新該排 Y
        var sumY = 0;
        for (var k = 0; k < currentRow.length; k += 1) {
          sumY += currentRow[k].y;
        }
        rowAnchorY = sumY / currentRow.length;
      }
    }
    rows.push(currentRow);

    var labels = new Array(seats.length);
    for (var rIdx = 0; rIdx < rows.length; rIdx += 1) {
      rows[rIdx].sort(function (a, b) {
        return a.x - b.x;
      });
      for (var cIdx = 0; cIdx < rows[rIdx].length; cIdx += 1) {
        labels[rows[rIdx][cIdx].idx] = (rIdx + 1) + '-' + (cIdx + 1);
      }
    }

    return seats.map(function (s, idx) {
      return {
        id: s.id,
        label: labels[idx],
        group: s.group,
        orig: { x: s.orig.x, y: s.orig.y, rot: s.orig.rot || 0 },
        grouped: s.grouped ? { x: s.grouped.x, y: s.grouped.y, rot: s.grouped.rot || 0 } : { x: s.orig.x, y: s.orig.y, rot: 0 }
      };
    });
  }

  /**
   * Mulberry32 可重現偽亂數產生器
   */
  function createRng(seed) {
    var t = (seed >>> 0) || 1;
    return function () {
      t += 0x6D2B79F5;
      var r = Math.imul(t ^ (t >>> 15), 1 | t);
      r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
      return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
    };
  }

  /**
   * 計算均衡容量配額
   */
  function buildCapacities(n, k) {
    var base = Math.floor(n / k);
    var rem = n % k;
    var caps = [];
    for (var i = 0; i < k; i += 1) {
      caps.push(base + (i < rem ? 1 : 0));
    }
    return caps;
  }

  /**
   * K-Means++ 初始化質心
   */
  function initCentroidsKpp(points, k, rng) {
    var n = points.length;
    var centroids = [];
    var firstIdx = Math.floor(rng() * n);
    centroids.push({ x: points[firstIdx].x, y: points[firstIdx].y });

    while (centroids.length < k) {
      var dists = new Array(n);
      var total = 0;
      for (var i = 0; i < n; i += 1) {
        var minD = Infinity;
        for (var c = 0; c < centroids.length; c += 1) {
          var d = distSq(points[i].x, points[i].y, centroids[c].x, centroids[c].y);
          if (d < minD) {
            minD = d;
          }
        }
        dists[i] = minD;
        total += minD;
      }

      if (total <= 1e-9) {
        var fallback = points[centroids.length % n];
        centroids.push({ x: fallback.x, y: fallback.y });
        continue;
      }

      var target = rng() * total;
      var acc = 0;
      var chosen = n - 1;
      for (var j = 0; j < n; j += 1) {
        acc += dists[j];
        if (acc >= target) {
          chosen = j;
          break;
        }
      }
      centroids.push({ x: points[chosen].x, y: points[chosen].y });
    }
    return centroids;
  }

  /**
   * 依據質心與各組配額進行優先級貪婪指派
   */
  function assignWithCapacity(points, centroids, capacities) {
    var n = points.length;
    var k = centroids.length;
    var remaining = capacities.slice();
    var assign = new Array(n);

    // 計算每個點到所有質心的距離排序與緊迫度（次近 - 最近）
    var items = [];
    for (var i = 0; i < n; i += 1) {
      var list = [];
      for (var c = 0; c < k; c += 1) {
        list.push({
          c: c,
          d: distSq(points[i].x, points[i].y, centroids[c].x, centroids[c].y)
        });
      }
      list.sort(function (a, b) { return a.d - b.d; });
      var regret = list.length > 1 ? (list[1].d - list[0].d) : 0;
      items.push({ idx: i, order: list, regret: regret });
    }

    items.sort(function (a, b) { return b.regret - a.regret; });

    for (var m = 0; m < items.length; m += 1) {
      var item = items[m];
      for (var p = 0; p < item.order.length; p += 1) {
        var cIdx = item.order[p].c;
        if (remaining[cIdx] > 0) {
          assign[item.idx] = cIdx;
          remaining[cIdx] -= 1;
          break;
        }
      }
    }
    return assign;
  }

  function computeCentroidsFromAssign(points, assign, k) {
    var sumX = new Array(k);
    var sumY = new Array(k);
    var cnt = new Array(k);
    for (var c = 0; c < k; c += 1) {
      sumX[c] = 0;
      sumY[c] = 0;
      cnt[c] = 0;
    }
    for (var i = 0; i < points.length; i += 1) {
      var g = assign[i];
      sumX[g] += points[i].x;
      sumY[g] += points[i].y;
      cnt[g] += 1;
    }
    var res = [];
    for (var j = 0; j < k; j += 1) {
      if (cnt[j] > 0) {
        res.push({ x: sumX[j] / cnt[j], y: sumY[j] / cnt[j], count: cnt[j] });
      } else {
        res.push({ x: 50, y: 50, count: 0 });
      }
    }
    return res;
  }

  function totalClusterCost(points, assign, centroids) {
    var sum = 0;
    for (var i = 0; i < points.length; i += 1) {
      var c = centroids[assign[i]];
      sum += distSq(points[i].x, points[i].y, c.x, c.y);
    }
    return sum;
  }

  /**
   * 階段 1：平衡空間分群（多起點 K-Means++ + 容量指派 + 2-opt 交換）
   */
  function balancedSpatialClustering(points, k, seed) {
    var n = points.length;
    var capacities = buildCapacities(n, k);
    var rng = createRng(seed || 1);
    var bestAssign = null;
    var bestCost = Infinity;
    var trials = 12;

    for (var t = 0; t < trials; t += 1) {
      var centroids = initCentroidsKpp(points, k, rng);
      var assign = null;

      for (var iter = 0; iter < 20; iter += 1) {
        var nextAssign = assignWithCapacity(points, centroids, capacities);
        var changed = !assign;
        if (!changed) {
          for (var i = 0; i < n; i += 1) {
            if (nextAssign[i] !== assign[i]) {
              changed = true;
              break;
            }
          }
        }
        assign = nextAssign;
        centroids = computeCentroidsFromAssign(points, assign, k);
        if (!changed) {
          break;
        }
      }

      // 2-opt 交換優化（保證維持各組人數不變）
      for (var pass = 0; pass < 30; pass += 1) {
        var improved = false;
        for (var a = 0; a < n; a += 1) {
          for (var b = a + 1; b < n; b += 1) {
            var ga = assign[a];
            var gb = assign[b];
            if (ga === gb) {
              continue;
            }
            var ca = centroids[ga];
            var cb = centroids[gb];
            var na = ca.count;
            var nb = cb.count;

            // 交換後對新質心的精確 SSE 變化計算，避免大筆資料重算
            var oldCost =
              distSq(points[a].x, points[a].y, ca.x, ca.y) +
              distSq(points[b].x, points[b].y, cb.x, cb.y);

            var newCaX = (ca.x * na - points[a].x + points[b].x) / na;
            var newCaY = (ca.y * na - points[a].y + points[b].y) / na;
            var newCbX = (cb.x * nb - points[b].x + points[a].x) / nb;
            var newCbY = (cb.y * nb - points[b].y + points[a].y) / nb;

            var deltaA = (na - 1) * distSq(ca.x, ca.y, newCaX, newCaY) +
              distSq(points[b].x, points[b].y, newCaX, newCaY) -
              (na - 1) * 0 - distSq(points[a].x, points[a].y, ca.x, ca.y);

            // 直接計算該兩組新總 SSE 變化量（比對原兩組 SSE）
            var oldGroupSSE = 0;
            var newGroupSSE = 0;
            for (var p = 0; p < n; p += 1) {
              if (assign[p] === ga) {
                oldGroupSSE += distSq(points[p].x, points[p].y, ca.x, ca.y);
                if (p !== a) {
                  newGroupSSE += distSq(points[p].x, points[p].y, newCaX, newCaY);
                } else {
                  newGroupSSE += distSq(points[p].x, points[p].y, newCbX, newCbY);
                }
              } else if (assign[p] === gb) {
                oldGroupSSE += distSq(points[p].x, points[p].y, cb.x, cb.y);
                if (p !== b) {
                  newGroupSSE += distSq(points[p].x, points[p].y, newCbX, newCbY);
                } else {
                  newGroupSSE += distSq(points[p].x, points[p].y, newCaX, newCaY);
                }
              }
            }

            if (newGroupSSE < oldGroupSSE - 1e-6) {
              assign[a] = gb;
              assign[b] = ga;
              centroids[ga] = { x: newCaX, y: newCaY, count: na };
              centroids[gb] = { x: newCbX, y: newCbY, count: nb };
              improved = true;
            }
            void oldCost;
            void deltaA;
          }
        }
        if (!improved) {
          break;
        }
      }

      var cost = totalClusterCost(points, assign, centroids);
      if (cost < bestCost) {
        bestCost = cost;
        bestAssign = assign.slice();
      }
    }

    // 依質心從前到後（Y 量化為 18% 一帶）、從左到右排序組號 0..k-1
    var finalCentroids = computeCentroidsFromAssign(points, bestAssign, k);
    var order = [];
    for (var c = 0; c < k; c += 1) {
      order.push({ oldId: c, x: finalCentroids[c].x, y: finalCentroids[c].y });
    }
    order.sort(function (u, v) {
      var bandU = Math.round(u.y / 18);
      var bandV = Math.round(v.y / 18);
      if (bandU !== bandV) {
        return bandU - bandV;
      }
      return u.x - v.x;
    });

    var remap = new Array(k);
    for (var r = 0; r < k; r += 1) {
      remap[order[r].oldId] = r;
    }

    return bestAssign.map(function (g) {
      return remap[g];
    });
  }

  /**
   * 估算該組人數 m 的島嶼外框半寬、半高（含旋轉後佔位）
   */
  function estimateIslandHalfBounds(m, deskW, deskH) {
    var dx = deskW * 1.12;
    var dy = deskH * 1.18;
    var cols = 2;
    var rows = 2;
    var extraSideX = 0;

    if (m <= 1) {
      cols = 1;
      rows = 1;
    } else if (m === 2) {
      cols = 2;
      rows = 1;
    } else if (m <= 4) {
      cols = 2;
      rows = 2;
    } else if (m === 5) {
      cols = 2;
      rows = 2;
      extraSideX = deskH * 0.9;
    } else if (m === 6) {
      cols = 3;
      rows = 2;
    } else if (m === 7) {
      cols = 3;
      rows = 2;
      extraSideX = deskH * 0.9;
    } else if (m === 8) {
      cols = 3;
      rows = 2;
      extraSideX = deskH * 1.5;
    } else {
      var topBottom = Math.ceil((m - 2) / 2);
      cols = Math.max(3, topBottom);
      rows = 2;
      extraSideX = deskH * 1.5;
    }

    var halfW = ((cols - 1) * dx + deskW + extraSideX) / 2;
    var halfH = ((rows - 1) * dy + deskH) / 2;
    return {
      halfW: Math.max(halfW, deskW * 0.8),
      halfH: Math.max(halfH, deskH * 0.8)
    };
  }

  /**
   * 階段 2：推開重疊的島嶼中心，保留走道空間並約束於地板安全邊界內
   */
  function separateIslandCenters(islands, deskW, deskH) {
    var k = islands.length;
    var aisle = 3.2;
    var iter, i, j;

    for (iter = 0; iter < 55; iter += 1) {
      var moved = false;
      for (i = 0; i < k; i += 1) {
        for (j = i + 1; j < k; j += 1) {
          var a = islands[i];
          var b = islands[j];
          var reqX = a.halfW + b.halfW + aisle;
          var reqY = a.halfH + b.halfH + aisle;

          var dx = b.x - a.x;
          var dy = b.y - a.y;
          var overlapX = reqX - Math.abs(dx);
          var overlapY = reqY - Math.abs(dy);

          if (overlapX > 0 && overlapY > 0) {
            moved = true;
            if (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01) {
              dx = (i % 2 === 0 ? -1 : 1) * 0.5;
              dy = 0.5;
            }
            if (overlapX < overlapY) {
              var pushX = (overlapX * 0.52) * (dx >= 0 ? 1 : -1);
              a.x -= pushX;
              b.x += pushX;
            } else {
              var pushY = (overlapY * 0.52) * (dy >= 0 ? 1 : -1);
              a.y -= pushY;
              b.y += pushY;
            }
          }
        }
      }

      // 夾限安全邊界
      for (i = 0; i < k; i += 1) {
        var isl = islands[i];
        var minX = isl.halfW + 5.5;
        var maxX = 94.5 - isl.halfW;
        var minY = isl.halfH + 7.0;
        var maxY = 93.0 - isl.halfH;
        if (minX > maxX) {
          isl.x = 50;
        } else {
          isl.x = clamp(isl.x, minX, maxX);
        }
        if (minY > maxY) {
          isl.y = 50;
        } else {
          isl.y = clamp(isl.y, minY, maxY);
        }
      }

      if (!moved && iter > 5) {
        break;
      }
    }
    return islands;
  }

  /**
   * 階段 3：依人數 m 產生整齊的矩形併桌圍坐槽位（含朝向角度）
   */
  function buildIslandSlots(cx, cy, m, deskW, deskH) {
    var dx = deskW * 1.12;
    var dy = deskH * 1.18;
    var sideOffset = deskW * 0.05 + deskH * 0.56;
    var slots = [];
    var sideDir = cx <= 50 ? 1 : -1; // 靠左島嶼側坐放右側，靠右島嶼側坐放左側
    var i;

    if (m <= 1) {
      slots.push({ x: cx, y: cy, rot: 0 });
    } else if (m === 2) {
      slots.push({ x: cx - dx * 0.62, y: cy, rot: 90 });
      slots.push({ x: cx + dx * 0.62, y: cy, rot: -90 });
    } else if (m === 3) {
      slots.push({ x: cx - dx * 0.5, y: cy - dy * 0.5, rot: 180 });
      slots.push({ x: cx + dx * 0.5, y: cy - dy * 0.5, rot: 180 });
      slots.push({ x: cx, y: cy + dy * 0.5, rot: 0 });
    } else if (m === 4) {
      slots.push({ x: cx - dx * 0.5, y: cy - dy * 0.5, rot: 180 });
      slots.push({ x: cx + dx * 0.5, y: cy - dy * 0.5, rot: 180 });
      slots.push({ x: cx - dx * 0.5, y: cy + dy * 0.5, rot: 0 });
      slots.push({ x: cx + dx * 0.5, y: cy + dy * 0.5, rot: 0 });
    } else if (m === 5) {
      slots.push({ x: cx - dx * 0.5, y: cy - dy * 0.5, rot: 180 });
      slots.push({ x: cx + dx * 0.5, y: cy - dy * 0.5, rot: 180 });
      slots.push({ x: cx - dx * 0.5, y: cy + dy * 0.5, rot: 0 });
      slots.push({ x: cx + dx * 0.5, y: cy + dy * 0.5, rot: 0 });
      slots.push({
        x: cx + sideDir * (dx * 0.5 + sideOffset + deskW * 0.5),
        y: cy,
        rot: sideDir > 0 ? -90 : 90
      });
    } else if (m === 6) {
      for (i = -1; i <= 1; i += 1) {
        slots.push({ x: cx + i * dx, y: cy - dy * 0.5, rot: 180 });
      }
      for (i = -1; i <= 1; i += 1) {
        slots.push({ x: cx + i * dx, y: cy + dy * 0.5, rot: 0 });
      }
    } else if (m === 7) {
      for (i = -1; i <= 1; i += 1) {
        slots.push({ x: cx + i * dx, y: cy - dy * 0.5, rot: 180 });
      }
      for (i = -1; i <= 1; i += 1) {
        slots.push({ x: cx + i * dx, y: cy + dy * 0.5, rot: 0 });
      }
      slots.push({
        x: cx + sideDir * (dx + sideOffset + deskW * 0.5),
        y: cy,
        rot: sideDir > 0 ? -90 : 90
      });
    } else if (m === 8) {
      for (i = -1; i <= 1; i += 1) {
        slots.push({ x: cx + i * dx, y: cy - dy * 0.5, rot: 180 });
      }
      for (i = -1; i <= 1; i += 1) {
        slots.push({ x: cx + i * dx, y: cy + dy * 0.5, rot: 0 });
      }
      slots.push({ x: cx - (dx + sideOffset + deskW * 0.5), y: cy, rot: 90 });
      slots.push({ x: cx + (dx + sideOffset + deskW * 0.5), y: cy, rot: -90 });
    } else {
      var topCount = Math.ceil((m - 2) / 2);
      var botCount = m - 2 - topCount;
      for (i = 0; i < topCount; i += 1) {
        slots.push({ x: cx + (i - (topCount - 1) / 2) * dx, y: cy - dy * 0.5, rot: 180 });
      }
      for (i = 0; i < botCount; i += 1) {
        slots.push({ x: cx + (i - (botCount - 1) / 2) * dx, y: cy + dy * 0.5, rot: 0 });
      }
      var maxCols = Math.max(topCount, botCount);
      var sideX = ((maxCols - 1) / 2) * dx + sideOffset + deskW * 0.5;
      slots.push({ x: cx - sideX, y: cy, rot: 90 });
      slots.push({ x: cx + sideX, y: cy, rot: -90 });
    }

    return slots.map(function (s) {
      return {
        x: clamp(Math.round(s.x * 10) / 10, 6, 94),
        y: clamp(Math.round(s.y * 10) / 10, 8, 92),
        rot: s.rot
      };
    });
  }

  /**
   * 階段 4：組內最小移動距離配對（距離貪婪 + 2-opt）
   */
  function matchSeatsToSlots(groupSeats, slots) {
    var m = groupSeats.length;
    var used = new Array(m);
    var mapping = new Array(m); // mapping[seatIdx] = slotIdx
    var i, j;

    // 預計算所有距離
    var pairs = [];
    for (i = 0; i < m; i += 1) {
      for (j = 0; j < m; j += 1) {
        pairs.push({
          s: i,
          t: j,
          d: Math.hypot(groupSeats[i].orig.x - slots[j].x, groupSeats[i].orig.y - slots[j].y)
        });
      }
    }
    pairs.sort(function (a, b) { return a.d - b.d; });

    var seatDone = new Array(m);
    for (i = 0; i < pairs.length; i += 1) {
      var p = pairs[i];
      if (!seatDone[p.s] && !used[p.t]) {
        seatDone[p.s] = true;
        used[p.t] = true;
        mapping[p.s] = p.t;
      }
    }

    // 2-opt 交換最小化總移動距離
    for (var pass = 0; pass < 20; pass += 1) {
      var improved = false;
      for (i = 0; i < m; i += 1) {
        for (j = i + 1; j < m; j += 1) {
          var si = mapping[i];
          var sj = mapping[j];
          var cur =
            Math.hypot(groupSeats[i].orig.x - slots[si].x, groupSeats[i].orig.y - slots[si].y) +
            Math.hypot(groupSeats[j].orig.x - slots[sj].x, groupSeats[j].orig.y - slots[sj].y);
          var swp =
            Math.hypot(groupSeats[i].orig.x - slots[sj].x, groupSeats[i].orig.y - slots[sj].y) +
            Math.hypot(groupSeats[j].orig.x - slots[si].x, groupSeats[j].orig.y - slots[si].y);
          if (swp < cur - 0.05) {
            mapping[i] = sj;
            mapping[j] = si;
            improved = true;
          }
        }
      }
      if (!improved) {
        break;
      }
    }

    return mapping;
  }

  /**
   * 依座標產生區域名稱
   */
  function describeZone(x, y) {
    var v = y < 38 ? '前' : (y > 64 ? '後' : '中');
    var h = x < 36 ? '左' : (x > 64 ? '右' : '央');
    if (v === '中' && h === '央') {
      return '中央島';
    }
    if (h === '央') {
      return v + '中島';
    }
    return v + h + '島';
  }

  /**
   * 階段 5：為每個組別自動生成搬桌與復原口訣
   */
  function buildGroupRules(groupSeats, zone) {
    var turn180 = [];
    var turnSide = [];
    var stayFront = [];

    for (var i = 0; i < groupSeats.length; i += 1) {
      var s = groupSeats[i];
      var coord = '(' + s.label + ')';
      if (s.grouped.rot === 180) {
        turn180.push(coord);
      } else if (s.grouped.rot === 90 || s.grouped.rot === -90) {
        turnSide.push(coord);
      } else {
        stayFront.push(coord);
      }
    }

    var parts = [];
    if (turn180.length > 0) {
      parts.push(turn180.join('、') + ' 轉身向後');
    }
    if (stayFront.length > 0) {
      parts.push(stayFront.join('、') + ' 就近向前靠桌');
    }
    if (turnSide.length > 0) {
      parts.push(turnSide.join('、') + ' 轉向側邊圍坐');
    }
    var rule = parts.length > 0
      ? '於' + zone + '就近併桌：' + parts.join('，') + '。'
      : '於' + zone + '就近圍坐併桌。';

    var restoreParts = [];
    if (turn180.length > 0 || turnSide.length > 0) {
      restoreParts.push(turn180.concat(turnSide).join('、') + ' 轉回面向黑板');
    }
    if (stayFront.length > 0) {
      restoreParts.push('其餘微調退回原位對齊走道');
    }
    var restoreRule = restoreParts.length > 0
      ? restoreParts.join('，') + '。'
      : '全員面向黑板、微調退回原排原列對齊。';

    return { rule: rule, restoreRule: restoreRule };
  }

  /**
   * 核心入口：輸入初始座位陣列與目標組數，回傳完整分組配置
   */
  function autoGroupSeats(inputSeats, groupCount, options) {
    if (!Array.isArray(inputSeats) || inputSeats.length < 2) {
      throw new Error('至少需要 2 個座位才能進行自動分組。');
    }

    var opts = options || {};
    var n = inputSeats.length;
    var k = clamp(Math.round(groupCount) || 2, 1, Math.min(12, n));
    var seed = typeof opts.seed === 'number' ? opts.seed : 1;
    var metrics = computeDeskMetrics(n);

    var points = inputSeats.map(function (s) {
      return { x: Number(s.orig.x), y: Number(s.orig.y) };
    });

    // 1. 空間平衡分群
    var assign = balancedSpatialClustering(points, k, seed);

    // 2. 計算初始各組質心與外框尺寸並推開防重疊
    var islands = [];
    var bucket = [];
    var c, i;
    for (c = 0; c < k; c += 1) {
      bucket.push([]);
    }
    for (i = 0; i < n; i += 1) {
      bucket[assign[i]].push(i);
    }

    for (c = 0; c < k; c += 1) {
      var list = bucket[c];
      var sx = 0, sy = 0;
      for (i = 0; i < list.length; i += 1) {
        sx += points[list[i]].x;
        sy += points[list[i]].y;
      }
      var cx = list.length > 0 ? sx / list.length : 50;
      var cy = list.length > 0 ? sy / list.length : 50;
      var bounds = estimateIslandHalfBounds(list.length, metrics.deskW, metrics.deskH);
      islands.push({
        groupId: c + 1,
        x: cx,
        y: cy,
        halfW: bounds.halfW,
        halfH: bounds.halfH
      });
    }

    separateIslandCenters(islands, metrics.deskW, metrics.deskH);

    // 3 & 4. 產生目標槽位並執行最小移動配對
    var outSeats = inputSeats.map(function (s, idx) {
      return {
        id: s.id,
        label: s.label,
        group: assign[idx] + 1,
        orig: {
          x: Math.round(s.orig.x * 10) / 10,
          y: Math.round(s.orig.y * 10) / 10,
          rot: s.orig.rot || 0
        },
        grouped: { x: s.orig.x, y: s.orig.y, rot: 0 }
      };
    });

    var groups = [];
    var islandCenters = {};

    for (c = 0; c < k; c += 1) {
      var gId = c + 1;
      var isl = islands[c];
      var groupSeatIndices = bucket[c];
      var groupSeats = groupSeatIndices.map(function (idx) { return outSeats[idx]; });
      var slots = buildIslandSlots(isl.x, isl.y, groupSeats.length, metrics.deskW, metrics.deskH);
      var mapping = matchSeatsToSlots(groupSeats, slots);

      for (i = 0; i < groupSeats.length; i += 1) {
        var slot = slots[mapping[i]];
        groupSeats[i].grouped = {
          x: slot.x,
          y: slot.y,
          rot: slot.rot
        };
      }

      // 重新計算該組實際包絡中心做為標籤位置
      var minY = Infinity, sumX = 0, sumY = 0;
      for (i = 0; i < groupSeats.length; i += 1) {
        sumX += groupSeats[i].grouped.x;
        sumY += groupSeats[i].grouped.y;
        if (groupSeats[i].grouped.y < minY) {
          minY = groupSeats[i].grouped.y;
        }
      }
      var avgX = groupSeats.length > 0 ? sumX / groupSeats.length : isl.x;
      var avgY = groupSeats.length > 0 ? sumY / groupSeats.length : isl.y;
      var badgeY = clamp(minY - metrics.deskH * 0.9, 5, 92);

      islandCenters[gId] = {
        x: Math.round(avgX * 10) / 10,
        y: Math.round(avgY * 10) / 10,
        badgeY: Math.round(badgeY * 10) / 10
      };

      var zone = describeZone(avgX, avgY);
      var rules = buildGroupRules(groupSeats, zone);
      var palette = GROUP_PALETTE[(gId - 1) % GROUP_PALETTE.length];

      groups.push({
        id: gId,
        name: '第 ' + gId + ' 組',
        zone: zone,
        color: palette.color,
        softBg: palette.softBg,
        count: groupSeats.length,
        rule: rules.rule,
        restoreRule: rules.restoreRule
      });
    }

    return {
      groups: groups,
      seats: outSeats,
      islandCenters: islandCenters,
      metrics: metrics
    };
  }

  var api = {
    GROUP_PALETTE: GROUP_PALETTE,
    computeDeskMetrics: computeDeskMetrics,
    generateGridSeats: generateGridSeats,
    relabelSeatsByPosition: relabelSeatsByPosition,
    autoGroupSeats: autoGroupSeats,
    describeZone: describeZone,
    buildGroupRules: buildGroupRules
  };

  global.GroupingEngine = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
