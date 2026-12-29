import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ClsModule } from 'nestjs-cls';
import { PrismaModule } from './prisma/prisma.module';
import { AppController } from './app.controller';
import { AuthModule } from './auth/auth.module';
import { AcademicsModule } from './academics/academics.module';
import { UsersModule } from './users/users.module';
import { StudentsModule } from './students/students.module';
import { MarksModule } from './marks/marks.module';
import { ResultsModule } from './results/results.module';
import { PlatformModule } from './platform/platform.module';
import { AccountsModule } from './accounts/accounts.module';
import { PortalModule } from './portal/portal.module';
import { TransfersModule } from './transfers/transfer.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    ClsModule.forRoot({ global: true, middleware: { mount: true } }),
    PrismaModule,
    AuthModule,
    AcademicsModule,
    UsersModule,
    StudentsModule,
    MarksModule,
    ResultsModule,
    PlatformModule,
    AccountsModule,
    PortalModule,
    TransfersModule,
  ],
  controllers: [AppController],
})
export class AppModule {}