import { Module } from '@nestjs/common';
import { BullBoardModule as NestBullBoardModule } from '@bull-board/nestjs';
import { ExpressAdapter } from '@bull-board/express';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { QueueConfigService } from '../queue/queue-config.service';

@Module({
  imports: [
    ConfigModule,
    NestBullBoardModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => {
        const queueConfig = new QueueConfigService(configService);
        const bullBoardConfig = queueConfig.getBullBoardConfig();

        const adapter = new ExpressAdapter();
        adapter.setBasePath(bullBoardConfig.path);

        // Add basic auth middleware to Bull Board
        const username = bullBoardConfig.username;
        const password = bullBoardConfig.password;
        if (username && password && password !== 'change-me') {
          adapter.getRouter().use((req: any, res: any, next: any) => {
            const auth = req.headers.authorization;
            if (!auth || !auth.startsWith('Basic ')) {
              res.setHeader('WWW-Authenticate', 'Basic realm="Bull Board"');
              return res.status(401).send('Authentication required');
            }
            const [user, pass] = Buffer.from(auth.slice(6), 'base64').toString().split(':');
            if (user !== username || pass !== password) {
              res.setHeader('WWW-Authenticate', 'Basic realm="Bull Board"');
              return res.status(401).send('Invalid credentials');
            }
            next();
          });
        }

        return {
          route: bullBoardConfig.path,
          adapter: ExpressAdapter,
        };
      },
    }),
  ],
})
export class BullBoardModule {}
