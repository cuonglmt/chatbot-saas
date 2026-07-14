import { Injectable, Logger } from '@nestjs/common';

export interface SystemDetectionResult {
  detectedSystem: string | null;
  confidence: 'high' | 'medium' | 'low';
  matchedKeywords: string[];
}

interface SystemKeywordConfig {
  system: string;
  primary: string[]; // High-confidence keywords unique to this system
  secondary: string[]; // Medium-confidence keywords (may overlap)
}

@Injectable()
export class SystemDetectionService {
  private readonly logger = new Logger(SystemDetectionService.name);

  private readonly systemKeywords: SystemKeywordConfig[] = [
    {
      system: 'STM',
      primary: [
        'trip', 'chuyến xe', 'tài xế', 'lái xe', 'driver',
        'delivery order', 'vận tải', 'transport', 'lộ trình',
        'gps', 'pickup', 'giao nhận', 'giao hàng',
        'nhiên liệu', 'fuel', 'xe', 'vehicle',
        'mobile app', 'geofencing', 'fleet',
        'delivery status', 'delivery cost', 'transport report',
        'vehicle tracking', 'gps tracking', 'delivery tracking',
        'transport management', 'tms', 'stm',
      ],
      secondary: [
        'DO', 'chuyến', 'vận chuyển', 'phí vận chuyển',
        'bảo trì xe', 'maintenance', 'delay', 'delivery',
        'báo cáo vận tải', 'truck', 'notification delivery',
        'trạng thái DO', 'chi tiết DO', 'route',
        'cảnh báo', 'báo cáo trip',
      ],
    },
    {
      system: 'SWM',
      primary: [
        'kho', 'warehouse', 'tồn kho', 'inventory', 'putaway',
        'picking', 'pallet', 'barcode', 'sku', 'nhập kho',
        'xuất kho', 'bin', 'wms', 'fifo', 'batch',
        'cross dock', 'replenishment', 'cycle count',
        'data intake', 'DI', 'goods receipt', 'outbound',
        'inbound', 'vỏ bao', 'grade code', 'BOM',
        'quality control', 'labour management',
        'equipment tracking', 'picking route',
        'goods movement', 'performance metrics',
      ],
      secondary: [
        'scan', 'kiểm kê', 'stock', 'location', 'space',
        'nhập hàng', 'xuất hàng', 'hàng hoá', 'labour',
        'equipment', 'capacity', 'dock', 'space optimization',
        'chuyển động hàng', 'thiết bị',
      ],
    },
    {
      system: 'COS',
      primary: [
        'container', 'booking', 'depot', 'gate', 'hãng tàu',
        'shipping line', 'eir', 'lưu container', 'reuse',
        'customs', 'clearance', 'port', 'demurrage',
        'dem/det', 'cảng', 'container tracking',
        'container pickup', 'shipping schedule',
      ],
      secondary: [
        'shipping', 'tàu', 'phí phát sinh',
      ],
    },
    {
      system: 'Training',
      primary: [
        'đào tạo', 'training', 'onboarding', 'mentor',
        'mentee', 'intern', 'thử việc', 'lộ trình đào tạo',
        'user manual', 'implementation guide',
        'best practice', 'troubleshoot',
        'implementation checklist', 'change management',
        'user adoption', 'documentation',
        'người dùng mới',
      ],
      secondary: [
        'hướng dẫn sử dụng', 'tài liệu hướng dẫn',
        'hướng dẫn', 'triển khai',
      ],
    },
  ];

  detect(query: string): SystemDetectionResult {
    const normalizedQuery = query.toLowerCase().trim();

    if (!normalizedQuery || normalizedQuery.length < 2) {
      return { detectedSystem: null, confidence: 'low', matchedKeywords: [] };
    }

    const scores: Array<{
      system: string;
      score: number;
      matchedKeywords: string[];
    }> = [];

    for (const config of this.systemKeywords) {
      let score = 0;
      const matched: string[] = [];

      for (const keyword of config.primary) {
        if (this.matchKeyword(normalizedQuery, keyword.toLowerCase())) {
          score += 2;
          matched.push(keyword);
        }
      }

      for (const keyword of config.secondary) {
        if (this.matchKeyword(normalizedQuery, keyword.toLowerCase())) {
          score += 1;
          matched.push(keyword);
        }
      }

      if (score > 0) {
        scores.push({ system: config.system, score, matchedKeywords: matched });
      }
    }

    if (scores.length === 0) {
      return { detectedSystem: null, confidence: 'low', matchedKeywords: [] };
    }

    scores.sort((a, b) => b.score - a.score);
    const best = scores[0];
    const secondBest = scores[1];

    // Determine confidence
    let confidence: 'high' | 'medium' | 'low';
    if (best.score >= 4) {
      confidence = 'high';
    } else if (!secondBest || best.score > secondBest.score) {
      // Clear winner (even score=1) - trust single-system match
      confidence = best.score >= 2 ? 'medium' : 'medium';
    } else {
      // Ambiguous - multiple systems match with equal scores
      confidence = 'low';
    }

    this.logger.debug(
      `System detection: "${query}" -> ${best.system} (${confidence}, score=${best.score}, keywords=[${best.matchedKeywords.join(',')}])`,
    );

    return {
      detectedSystem: best.system,
      confidence,
      matchedKeywords: best.matchedKeywords,
    };
  }

  private matchKeyword(query: string, keyword: string): boolean {
    // For short keywords (<=3 chars), use word boundary to avoid false matches
    if (keyword.length <= 3) {
      const regex = new RegExp(`(?:^|\\s|[^a-zA-Zàáảãạăắằẳẵặâấầẩẫậèéẻẽẹêếềểễệìíỉĩịòóỏõọôốồổỗộơớờởỡợùúủũụưứừửữựỳýỷỹỵđ])${keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:$|\\s|[^a-zA-Zàáảãạăắằẳẵặâấầẩẫậèéẻẽẹêếềểễệìíỉĩịòóỏõọôốồổỗộơớờởỡợùúủũụưứừửữựỳýỷỹỵđ])`, 'i');
      return regex.test(` ${query} `);
    }
    return query.includes(keyword);
  }
}
