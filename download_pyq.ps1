$ErrorActionPreference = "Continue"
$base = "C:\Users\ERCA\Desktop\CBSEExamPrepClass10\CBSE_PYQs"
New-Item -ItemType Directory -Force $base | Out-Null

$items = @(
  @{S="English";Y=2024;I="1_fIfG4i0ZLYmfCtaCck-Zdbog2zvoTjS"},
  @{S="English";Y=2023;I="1gCW1Jmqk-L7dklNeehzk9LTxPBaYLAiL"},
  @{S="English";Y=2022;I="1RHC2tGRnY47pKcNNYBZARvo-D4p--0G4"},
  @{S="English";Y=2020;I="1XVbgEgBv8UaUskTfw96dFHYDJjiuKqjZ"},
  @{S="English";Y=2019;I="1tSt5HbNx5iBVgcyaw7EjbwfmEe1J0Rf0"},
  @{S="English";Y=2018;I="1HedKt5cEwsy6DvLRUxiycPjvUGwHxPqV"},
  @{S="English";Y=2017;I="1edY22RDp_NlydbsXabHt1O_n5PWks4Cx"},
  @{S="English";Y=2016;I="11kkw5vR-dtkDhAChDrLvFQPfIApjtKTz"},
  @{S="English";Y=2015;I="1lebiM_ExkBghyvCo4Tpx1jWldtXxJO4I"},
  @{S="English";Y=2014;I="1r9ilMDPLN0wVRtKxKswNB2SLPCmRwvFV"},

  @{S="Maths";Y=2024;I="1wygAeP3VBq-MBjOCQSIF5ZnlrcAGhala"},
  @{S="Maths";Y=2023;I="19Q44lYVs8nDCmERkl-Q1AxW7AANF691i"},
  @{S="Maths";Y=2022;I="1x1hzXYOZe3g4TioRs8qCwc6x_qIr7YCZ"},
  @{S="Maths";Y=2020;I="1ue3JVriN6cDA-U3Y7u0dHwfMV5G6lkw4"},
  @{S="Maths";Y=2019;I="1gosmt-4mp2PzS6GaLM2LxpEHm0SKtBTO"},
  @{S="Maths";Y=2018;I="1j44r2YUU2DUbhp72lXqCRzOnD9gJ-pR7"},
  @{S="Maths";Y=2017;I="1ZAxTxDDnNPVTKHWEMhFtFWqNE9uXKIWP"},
  @{S="Maths";Y=2016;I="1Muc1KJO2SNx_6_CDFDk3CgQIAxKb5e5_"},
  @{S="Maths";Y=2015;I="14ymzD8bqmTpIm-OuUQhWZp-W_dU92nY9"},
  @{S="Maths";Y=2014;I="12aiKhwjJnGVkoQLokX5dz7D_STcRn_ZP"},

  @{S="Science";Y=2024;I="1MQLojw4A8K9FvlGo9CPzUAXfYvCQTbJY"},
  @{S="Science";Y=2023;I="1RSkm98S_UyrBULm-aJ7x62KPIVDUtwgu"},
  @{S="Science";Y=2022;I="13TTQXlQGZERHmqQopFIfehQKRxq_EIbT"},
  @{S="Science";Y=2020;I="1XWkx56HYqfgAt5jVCX6iHdaILdbXpsM_"},
  @{S="Science";Y=2019;I="1onBZ4e2Thw8ckpjROZtIIWmlywjMqv5L"},
  @{S="Science";Y=2018;I="1dXFaduPdEQClCk0fI0C-pm8UGKnFAmYy"},
  @{S="Science";Y=2017;I="151nvt1lK_dKK7lniQ52aM0lSxxmeQUPU"},
  @{S="Science";Y=2016;I="1QFVJPHJvjyFbGrwJy6t-7q8cvjd40TTm"},
  @{S="Science";Y=2015;I="1sjTW0ri0Vi0koEYG7sAjSr9CqPeLhRA9"},
  @{S="Science";Y=2014;I="1R8qRgZgxXqRBRI6ZbkMGLJFL4qkbwzbe"},

  @{S="SST";Y=2024;I="10D-OOohXhorwM9kI92xShfQq4ndCIET-"},
  @{S="SST";Y=2023;I="1FLjfFC7QizKBf09TjF-GnsJED9pWZYUb"},
  @{S="SST";Y=2022;I="1W8ydtyoGKE_UnDJ2BmiA85i0IDnvfuS-"},
  @{S="SST";Y=2020;I="1Z9WxM_gblV98IV3FOO_bC-AXK2Oo-cGz"},
  @{S="SST";Y=2019;I="1-4jBOJeK_T3wD8mwRDIYuYtUDh1Zdze_"},
  @{S="SST";Y=2018;I="14m3yiMJCI0US0kZVmbmlMpitB1X50Oe_"},
  @{S="SST";Y=2017;I="1abrR9oMHbtm6zay93nFiVEVzgQklflRa"},
  @{S="SST";Y=2016;I="1hmzYKOHtEVGjuEqT77Hc9qR76KF_wzds"},
  @{S="SST";Y=2015;I="1AIVlvPd1RTih8El5yVtGn6kEkWqio-PS"},
  @{S="SST";Y=2014;I="12nvmfBmuNt1csCwve1tISYnMDHfd8wgW"}
)

foreach ($it in $items) {
  $out = Join-Path $base ("{0}_PYQs_{1}.pdf" -f $it.S, $it.Y)
  Write-Host "Downloading $($it.S) PYQ $($it.Y) ..."
  $url = "https://drive.google.com/uc?export=download&id=" + $it.I + "&confirm=t"
  curl.exe -L --max-time 240 -A "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36" -o $out $url | Out-Null
  Start-Sleep -Milliseconds 2000
}

Write-Host "ALL DONE"
