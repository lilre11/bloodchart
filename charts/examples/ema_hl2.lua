-- EMA 10 of the middle of each candle, (high + low) / 2.
-- It starts as the plain average of the first 10, then moves 2 / 11 of the way each candle.

name = "EMA 10 hl2"

local length = 10
local weight = 2 / (length + 1)
local seen = 0
local sum = 0
local value = nil

function bar(o, h, l, c, v, t)
  local mid = (h + l) / 2
  if seen < length then
    seen = seen + 1
    sum = sum + mid
    if seen == length then
      value = sum / length
    end
  else
    value = value + (mid - value) * weight
  end
  return value
end
