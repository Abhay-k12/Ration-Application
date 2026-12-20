package com.rationApplication.RationApplication.repository;

import com.rationApplication.RationApplication.entity.ChatAttachment;
import org.springframework.data.mongodb.repository.MongoRepository;
import org.springframework.stereotype.Repository;

@Repository
public interface ChatAttachmentRepository extends MongoRepository<ChatAttachment, String> {
}
