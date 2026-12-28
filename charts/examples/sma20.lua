-- SMA 20: the plain average of the last 20 closes, drawn over the prices.
--
-- Blood Charts calls bar(o, h, l, c, v, t) once for every closed candle, oldest first:
--   o, h, l, c  open, high, low and close
--   v           volume
--   t           open time, UTC, in Unix seconds
-- Return a number to draw it, or nil to leave a gap at that candle.
-- Anything kept from one candle to the next lives in variables outside bar.

name = "SMA 20"

local length = 20
local closes = {}

function bar(o, h, l, c, v, t)
  closes[#closes + 1] = c
  if #closes < length then
    return nil
  end
  local sum = 0
  for i = #closes - length + 1, #closes do
    sum = sum + closes[i]
  end
  return sum / length
end
