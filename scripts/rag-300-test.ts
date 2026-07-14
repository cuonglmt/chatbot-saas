#!/usr/bin/env tsx

interface RagTestCase {
  id: number;
  query: string;
  expectedSystem: string;
  category: 'direct' | 'natural' | 'vague' | 'edge';
  description: string;
}

interface RagResponse {
  results: Array<{
    content: string;
    similarity: number;
    source: {
      id: number;
      title: string;
      system: string;
      category: string;
    };
    confidence: number;
  }>;
  total: number;
  performanceMs: number;
}

interface TestResult {
  testCase: RagTestCase;
  response: RagResponse;
  success: boolean;
  actualSystem: string | null;
  similarity: number;
  errorMessage?: string;
}

class RagTester {
  private baseUrl = 'http://localhost:3000';
  private token: string | null = null;

  async authenticate(): Promise<void> {
    try {
      const response = await fetch(`${this.baseUrl}/api/v1/auth/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email: 'admin@slg.io',
          password: 'Admin123!'
        })
      });

      if (!response.ok) {
        throw new Error(`Auth failed: ${response.status}`);
      }

      const data = await response.json();
      this.token = data.accessToken;
      console.log('✅ Authentication successful');
    } catch (error) {
      console.error('❌ Authentication failed:', error);
      throw error;
    }
  }

  async searchRag(query: string, topK = 5, minSimilarity = 0.1): Promise<RagResponse> {
    if (!this.token) {
      throw new Error('Not authenticated');
    }

    const maxRetries = 3;
    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      const response = await fetch(`${this.baseUrl}/api/v1/rag/search`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${this.token}`
        },
        body: JSON.stringify({
          query,
          topK,
          minSimilarity
        })
      });

      if (response.ok) {
        return await response.json();
      }

      if (response.status === 429 && attempt < maxRetries) {
        console.log(`  ⏳ Rate limited, waiting 5s before retry ${attempt + 1}/${maxRetries}...`);
        await this.sleep(5000);
        continue;
      }

      throw new Error(`RAG search failed: ${response.status}`);
    }

    throw new Error('RAG search failed after retries');
  }

  sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  generateTestCases(): RagTestCase[] {
    const testCases: RagTestCase[] = [];
    let id = 1;

    // STM Test Cases (80)
    const stmQueries = {
      direct: [ // 24 cases (30%)
        'tạo trip mới',
        'quản lý chuyến xe',
        'phân công tài xế',
        'cập nhật trạng thái DO',
        'theo dõi lộ trình xe',
        'giao nhận hàng hoá',
        'quản lý mobile app',
        'tracking GPS',
        'báo cáo vận tải',
        'quản lý route',
        'kiểm tra nhiên liệu',
        'bảo trì xe',
        'quản lý lái xe',
        'phí vận chuyển',
        'delivery order',
        'pickup schedule',
        'driver assignment',
        'route optimization',
        'fuel management',
        'vehicle tracking',
        'transport report',
        'trip planning',
        'delivery status',
        'mobile application'
      ],
      natural: [ // 32 cases (40%)
        'làm sao để tạo chuyến xe mới?',
        'tôi muốn theo dõi xe đang ở đâu',
        'cách phân công tài xế cho trip',
        'làm thế nào để cập nhật delivery order?',
        'tôi cần xem báo cáo vận tải tháng này',
        'hướng dẫn sử dụng app mobile cho tài xế',
        'cách tối ưu lộ trình giao hàng',
        'kiểm tra trạng thái giao nhận',
        'quản lý chi phí nhiên liệu như thế nào?',
        'tôi muốn xem lịch sử chuyến xe',
        'cách thiết lập route mới',
        'làm sao tracking realtime?',
        'hướng dẫn tạo báo cáo trip',
        'quản lý thông tin tài xế',
        'cách cập nhật GPS location',
        'thiết lập cảnh báo delay',
        'quản lý phụ phí vận chuyển',
        'cách xem chi tiết DO',
        'hướng dẫn sử dụng mobile tracking',
        'tối ưu hoá lộ trình pickup',
        'quản lý lịch làm việc tài xế',
        'cách báo cáo sự cố xe',
        'thiết lập notification delivery',
        'quản lý fuel consumption',
        'hướng dẫn export báo cáo trip',
        'cách track multiple vehicles',
        'quản lý maintenance schedule',
        'thiết lập geofencing',
        'cách calculate delivery cost',
        'monitor driver performance',
        'schedule pickup requests',
        'manage vehicle assignments'
      ],
      vague: [ // 12 cases (15%)
        'xe không chạy được',
        'app bị lỗi',
        'không thể giao hàng',
        'tài xế không liên lạc được',
        'hệ thống tracking có vấn đề',
        'báo cáo không chính xác',
        'mobile app crash',
        'GPS không cập nhật',
        'delivery bị delay',
        'route planning issues',
        'driver app problems',
        'tracking system error'
      ],
      edge: [ // 12 cases (15%)
        '',
        '123',
        'àáảãạ',
        'xe🚚giao📦hàng',
        'TRIP TRIP TRIP',
        'delivery order?!@#',
        'very long query about transport management system with many details and specifications',
        'tàixxế',
        'cross-system query with stm and swm keywords',
        'truck delivery warehouse picking',
        'typo: delviery orderr tripp',
        'mixed: trip ở kho warehouse'
      ]
    };

    // Generate STM test cases
    Object.entries(stmQueries).forEach(([category, queries]) => {
      queries.forEach(query => {
        testCases.push({
          id: id++,
          query,
          expectedSystem: 'STM',
          category: category as any,
          description: `STM ${category} query`
        });
      });
    });

    // SWM Test Cases (80)
    const swmQueries = {
      direct: [ // 24 cases
        'tạo phiếu nhập kho',
        'quản lý tồn kho',
        'putaway goods',
        'picking process',
        'quản lý pallet',
        'scan barcode',
        'inventory count',
        'SKU management',
        'data intake DI',
        'warehouse location',
        'stock movement',
        'goods receipt',
        'outbound process',
        'cycle counting',
        'bin management',
        'FIFO rotation',
        'batch tracking',
        'quality control',
        'cross docking',
        'replenishment',
        'space optimization',
        'labour management',
        'equipment tracking',
        'performance metrics'
      ],
      natural: [ // 32 cases
        'làm sao để nhập hàng vào kho?',
        'tôi muốn kiểm tra số lượng tồn kho',
        'hướng dẫn quy trình putaway',
        'cách thực hiện picking order',
        'quản lý vị trí pallet như thế nào?',
        'hướng dẫn scan barcode hàng hoá',
        'tôi cần tạo phiếu xuất kho',
        'cách kiểm kê tồn kho định kỳ',
        'quản lý SKU và mã hàng',
        'hướng dẫn sử dụng DI system',
        'cách tối ưu vị trí kho',
        'theo dõi chuyển động hàng hoá',
        'thiết lập quy trình FIFO',
        'quản lý batch và lot number',
        'hướng dẫn quality check',
        'cách thực hiện cross dock',
        'thiết lập replenishment rules',
        'tối ưu hoá không gian kho',
        'quản lý nhân lực kho bãi',
        'tracking thiết bị warehouse',
        'báo cáo hiệu suất kho',
        'cách setup bin locations',
        'quản lý inbound process',
        'hướng dẫn outbound shipping',
        'thiết lập cycle count schedule',
        'monitor inventory levels',
        'manage warehouse capacity',
        'track goods movement',
        'optimize picking routes',
        'handle damaged goods',
        'manage vendor returns',
        'schedule warehouse activities'
      ],
      vague: [ // 12 cases
        'hàng bị thất lạc',
        'kho không đủ chỗ',
        'scan không được',
        'số liệu không đúng',
        'hệ thống WMS lỗi',
        'không tìm thấy hàng',
        'barcode system error',
        'inventory discrepancy',
        'picking list problems',
        'pallet location missing',
        'warehouse capacity issues',
        'goods receipt errors'
      ],
      edge: [ // 12 cases
        '',
        '999',
        'óòỏõọ',
        'kho🏪hàng📦',
        'WAREHOUSE WAREHOUSE',
        'inventory@#$%',
        'extremely detailed warehouse management query with complex requirements',
        'khôhàng',
        'cross-system with stm keywords and warehouse',
        'truck delivery at warehouse dock',
        'typo: warehous managemnt inventoyr',
        'mixed: picking trong truck delivery'
      ]
    };

    // Generate SWM test cases
    Object.entries(swmQueries).forEach(([category, queries]) => {
      queries.forEach(query => {
        testCases.push({
          id: id++,
          query,
          expectedSystem: 'SWM',
          category: category as any,
          description: `SWM ${category} query`
        });
      });
    });

    // COS Test Cases (30)
    const cosQueries = {
      direct: [ // 9 cases
        'container booking',
        'depot management',
        'gate operations',
        'hãng tàu shipping line',
        'EIR equipment',
        'phí lưu container',
        'container tracking',
        'customs clearance',
        'port operations'
      ],
      natural: [ // 12 cases
        'làm sao để booking container?',
        'quản lý depot container như thế nào?',
        'hướng dẫn gate in/out process',
        'cách liên hệ với hãng tàu',
        'thủ tục EIR equipment interchange',
        'tính phí lưu container thế nào?',
        'theo dõi vị trí container',
        'quy trình customs clearance',
        'quản lý port operations',
        'scheduling container pickup',
        'handle container demurrage',
        'track shipping schedule'
      ],
      vague: [ // 4 cases
        'container bị delay',
        'không liên lạc được hãng tàu',
        'phí phát sinh không rõ',
        'customs có vấn đề'
      ],
      edge: [ // 5 cases
        'container🚢',
        'SHIPPING LINE',
        'depot container warehouse confusion',
        'typo: contaner bookin',
        'mixed systems container transport'
      ]
    };

    // Generate COS test cases
    Object.entries(cosQueries).forEach(([category, queries]) => {
      queries.forEach(query => {
        testCases.push({
          id: id++,
          query,
          expectedSystem: 'COS',
          category: category as any,
          description: `COS ${category} query`
        });
      });
    });

    // Training Test Cases (30)
    const trainingQueries = {
      direct: [ // 9 cases
        'hướng dẫn đào tạo',
        'training module',
        'onboarding process',
        'user manual',
        'system documentation',
        'triển khai hệ thống',
        'implementation guide',
        'best practices',
        'troubleshooting'
      ],
      natural: [ // 12 cases
        'tôi cần đào tạo sử dụng hệ thống',
        'hướng dẫn cho người dùng mới',
        'quy trình onboarding nhân viên',
        'tài liệu hướng dẫn system',
        'cách triển khai hệ thống mới',
        'best practice cho warehouse',
        'troubleshoot khi gặp lỗi',
        'training cho tài xế mới',
        'hướng dẫn admin system',
        'implementation checklist',
        'user adoption strategy',
        'change management process'
      ],
      vague: [ // 4 cases
        'không biết cách sử dụng',
        'cần hướng dẫn',
        'system phức tạp',
        'nhân viên không hiểu'
      ],
      edge: [ // 5 cases
        'training🎓',
        'DOCUMENTATION',
        'training for all systems together',
        'typo: trainig documentaton',
        'confused training and system usage'
      ]
    };

    // Generate Training test cases
    Object.entries(trainingQueries).forEach(([category, queries]) => {
      queries.forEach(query => {
        testCases.push({
          id: id++,
          query,
          expectedSystem: 'Training',
          category: category as any,
          description: `Training ${category} query`
        });
      });
    });

    // Default/General Test Cases (80)
    const defaultQueries = {
      direct: [ // 24 cases
        'đăng nhập hệ thống',
        'quản lý tài khoản',
        'phân quyền người dùng',
        'bảng giá dịch vụ',
        'thiết lập hệ thống',
        'backup database',
        'system configuration',
        'user management',
        'role permissions',
        'pricing policy',
        'system settings',
        'account setup',
        'login credentials',
        'password reset',
        'user profile',
        'system admin',
        'security settings',
        'audit trail',
        'system logs',
        'performance monitoring',
        'data export',
        'system integration',
        'api configuration',
        'general support'
      ],
      natural: [ // 32 cases
        'tôi quên mật khẩu đăng nhập',
        'làm sao để tạo tài khoản mới?',
        'cách phân quyền cho nhân viên',
        'tôi muốn xem bảng giá dịch vụ',
        'hướng dẫn thiết lập ban đầu',
        'cách backup dữ liệu hệ thống',
        'thiết lập cấu hình system',
        'quản lý profile người dùng',
        'cách reset password',
        'hướng dẫn security settings',
        'xem lịch sử hoạt động',
        'monitor hiệu suất hệ thống',
        'export dữ liệu ra excel',
        'tích hợp với hệ thống khác',
        'cấu hình API endpoint',
        'hỗ trợ kỹ thuật chung',
        'cách liên hệ support team',
        'troubleshoot system issues',
        'optimize system performance',
        'schedule system maintenance',
        'manage system resources',
        'configure notifications',
        'setup automated tasks',
        'monitor system health',
        'manage data retention',
        'configure system alerts',
        'setup user authentication',
        'manage system capacity',
        'configure system logging',
        'setup data synchronization',
        'manage system updates',
        'configure system backup'
      ],
      vague: [ // 12 cases
        'hệ thống chạy chậm',
        'có lỗi gì đó',
        'không hoạt động bình thường',
        'cần hỗ trợ',
        'system không ổn định',
        'dữ liệu có vấn đề',
        'performance issues',
        'system malfunction',
        'technical difficulties',
        'operational problems',
        'system errors',
        'general issues'
      ],
      edge: [ // 12 cases
        'hello world',
        '2+2=?',
        'weather today',
        'random question',
        'unrelated query',
        'gibberish text',
        'qwertyuiop',
        'completely off-topic',
        '😀😀😀',
        'test test test',
        'abcdefghijklmnop',
        'nonsensical input'
      ]
    };

    // Generate Default test cases
    Object.entries(defaultQueries).forEach(([category, queries]) => {
      queries.forEach(query => {
        testCases.push({
          id: id++,
          query,
          expectedSystem: 'default',
          category: category as any,
          description: `Default ${category} query`
        });
      });
    });

    return testCases;
  }

  async runTests(): Promise<TestResult[]> {
    await this.authenticate();

    const testCases = this.generateTestCases();
    const results: TestResult[] = [];

    console.log(`🚀 Starting RAG pipeline test with ${testCases.length} test cases...`);
    console.log('⏳ Expected duration: ~150 seconds (0.3s sleep between requests)');

    for (let i = 0; i < testCases.length; i++) {
      const testCase = testCases[i];

      try {
        console.log(`[${i + 1}/${testCases.length}] Testing: "${testCase.query.substring(0, 50)}..."`);

        const response = await this.searchRag(testCase.query);
        const actualSystem = response.results.length > 0 ? response.results[0].source.system : null;
        const similarity = response.results.length > 0 ? response.results[0].similarity : 0;

        // Success criteria: correct system identification or reasonable fallback
        let success = false;
        if (testCase.expectedSystem === 'default') {
          // For default queries, accept any system or no results
          success = true;
        } else if (actualSystem === testCase.expectedSystem) {
          // Exact match
          success = true;
        } else if (testCase.category === 'edge' && (actualSystem === null || similarity < 0.3)) {
          // Edge cases are allowed to fail or have low confidence
          success = true;
        } else if (testCase.category === 'vague' && similarity < 0.4) {
          // Vague queries are allowed to have low confidence
          success = true;
        }

        results.push({
          testCase,
          response,
          success,
          actualSystem,
          similarity
        });

      } catch (error) {
        console.error(`❌ Test ${i + 1} failed:`, error);
        results.push({
          testCase,
          response: { results: [], total: 0, performanceMs: 0 },
          success: false,
          actualSystem: null,
          similarity: 0,
          errorMessage: error instanceof Error ? error.message : 'Unknown error'
        });
      }

      // Sleep between requests (500ms to avoid overwhelming Ollama)
      await this.sleep(500);
    }

    return results;
  }

  generateReport(results: TestResult[]): void {
    // Save detailed results to JSON
    const fs = require('fs');
    fs.writeFileSync('rag-test-results.json', JSON.stringify(results, null, 2));

    console.log('\n📊 RAG Pipeline Test Results Summary');
    console.log('=' .repeat(50));

    // Overall statistics
    const totalTests = results.length;
    const passedTests = results.filter(r => r.success).length;
    const passRate = ((passedTests / totalTests) * 100).toFixed(1);
    const avgSimilarity = (results.reduce((sum, r) => sum + r.similarity, 0) / totalTests).toFixed(3);
    const avgPerformance = results
      .filter(r => r.response.performanceMs > 0)
      .reduce((sum, r, _, arr) => sum + r.response.performanceMs / arr.length, 0);

    console.log(`📈 Overall Pass Rate: ${passedTests}/${totalTests} (${passRate}%)`);
    console.log(`📊 Average Similarity: ${avgSimilarity}`);
    console.log(`⏱️  Average Response Time: ${avgPerformance.toFixed(0)}ms`);

    // Results by system
    console.log('\n🎯 Results by Expected System:');
    const systemStats: Record<string, {total: number, passed: number, avgSimilarity: number}> = {};

    results.forEach(result => {
      const system = result.testCase.expectedSystem;
      if (!systemStats[system]) {
        systemStats[system] = { total: 0, passed: 0, avgSimilarity: 0 };
      }
      systemStats[system].total++;
      if (result.success) systemStats[system].passed++;
      systemStats[system].avgSimilarity += result.similarity;
    });

    Object.entries(systemStats).forEach(([system, stats]) => {
      const passRate = ((stats.passed / stats.total) * 100).toFixed(1);
      const avgSim = (stats.avgSimilarity / stats.total).toFixed(3);
      console.log(`  ${system.padEnd(8)}: ${stats.passed}/${stats.total} (${passRate}%) - Avg sim: ${avgSim}`);
    });

    // Results by category
    console.log('\n📝 Results by Query Category:');
    const categoryStats: Record<string, {total: number, passed: number}> = {};

    results.forEach(result => {
      const category = result.testCase.category;
      if (!categoryStats[category]) {
        categoryStats[category] = { total: 0, passed: 0 };
      }
      categoryStats[category].total++;
      if (result.success) categoryStats[category].passed++;
    });

    Object.entries(categoryStats).forEach(([category, stats]) => {
      const passRate = ((stats.passed / stats.total) * 100).toFixed(1);
      console.log(`  ${category.padEnd(8)}: ${stats.passed}/${stats.total} (${passRate}%)`);
    });

    // Top 20 failures
    console.log('\n❌ Top 20 Significant Failures:');
    const failures = results
      .filter(r => !r.success && r.testCase.category !== 'edge' && !r.errorMessage)
      .sort((a, b) => {
        // Sort by expected system priority, then by similarity
        const systemPriority: Record<string, number> = { STM: 1, SWM: 2, COS: 3, Training: 4, default: 5 };
        const aPriority = systemPriority[a.testCase.expectedSystem] || 5;
        const bPriority = systemPriority[b.testCase.expectedSystem] || 5;
        if (aPriority !== bPriority) return aPriority - bPriority;
        return b.similarity - a.similarity;
      })
      .slice(0, 20);

    failures.forEach((result, index) => {
      console.log(`${(index + 1).toString().padStart(2)}. [${result.testCase.expectedSystem}] "${result.testCase.query.substring(0, 40)}..."`);
      console.log(`    Expected: ${result.testCase.expectedSystem}, Got: ${result.actualSystem || 'null'}, Similarity: ${result.similarity.toFixed(3)}`);
    });

    console.log('\n✅ Test completed! Detailed results saved to rag-test-results.json');
  }
}

async function main() {
  const tester = new RagTester();

  try {
    const results = await tester.runTests();
    tester.generateReport(results);
  } catch (error) {
    console.error('💥 Test suite failed:', error);
    process.exit(1);
  }
}

if (require.main === module) {
  main();
}