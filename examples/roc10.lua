-- ROC 10: how far the close has moved from the close 10 candles ago, in percent, drawn in a
-- pane of its own under the chart.
--
-- Blood Charts calls bar(o, h, l, c, v, t) once for every closed candle, oldest first:
--   o, h, l, c  open, high, low and close
--   v           volume
--   t           open time, UTC, in Unix seconds
-- Return a number to draw it, or nil to leave a gap at that candle.
-- Anything kept from one candle to the next lives in variables outside bar.
--
-- pane = true puts the line in its own pane, with its own scale, for values far from the
-- price. Without it the line is drawn over the candles.

name = "ROC 10"
pane = true

local length = 10
local closes = {}

function bar(o, h, l, c, v, t)
  closes[#closes + 1] = c
  if #closes <= length then
    return nil
  end
  local before = closes[#closes - length]
  return (c - before) / before * 100
end
