import { Module } from '@nestjs/common';
import { CommunicationModule } from '../communication/communication.module';
import { AuthModule } from '../platform/auth/auth.module';
import { ParentRecordModule } from '../parent-profile/parent-record.module';
import { LessonModule } from '../lessons/lesson.module';
import { TeacherFileModule } from '../teacher-file/teacher-file.module';
import { StaffProfileModule } from '../staff-profile/staff-profile.module';
import { ParentSearchSource } from '../parent-profile/parent-search.source';
import { StudentSearchSource } from '../lessons/student-search.source';
import { TeacherSearchSource } from '../teacher-file/teacher-search.source';
import { StaffSearchSource } from '../staff-profile/staff-search.source';
import { SearchController } from './search.controller';
import { SearchService } from './search.service';
import { SEARCH_SOURCES } from './search-source';

/** Detailed search. The sources are owned by the modules that own each rule; this module only asks them. */
@Module({
  imports: [CommunicationModule, AuthModule, ParentRecordModule, LessonModule, TeacherFileModule, StaffProfileModule],
  controllers: [SearchController],
  providers: [
    SearchService,
    {
      provide: SEARCH_SOURCES,
      useFactory: (...sources: unknown[]) => sources,
      inject: [ParentSearchSource, StudentSearchSource, TeacherSearchSource, StaffSearchSource],
    },
  ],
})
export class SearchModule {}
